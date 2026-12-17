import { basename, dirname, join } from 'node:path';

import { assert } from '@nzyme/utils/assert.js';

import { LinearApiError, LinearNetworkError, LinearRateLimitError } from '../backend/errors.js';
import type {
    LinearDocsBackend,
    LinearDocument,
    LinearDocumentPlacement,
    LinearProject,
} from '../backend/LinearDocsBackend.js';
import { parseDocFile, serializeDocFile } from '../doc/codec.js';
import type { DocFile } from '../doc/codec.js';
import { holdsRecordText, overviewRecord, recordFile } from '../doc/recordFile.js';
import type { MirroredRecord } from '../doc/recordFile.js';
import { OTHER_FOLDER, computeLayout } from '../layout/computeLayout.js';
import { contentHash } from '../state/contentHash.js';
import type { FileState, StateStore, SyncState } from '../state/StateStore.js';
import { pathDepth } from '../utils/pathDepth.js';
import { readFileIfExists } from '../utils/readFileIfExists.js';
import { writeFileAtomic } from '../utils/writeFileAtomic.js';
import { writeFileIfUnchanged } from '../utils/writeFileIfUnchanged.js';
import { hasConflictMarkers, mergeDocument } from './merge.js';
import { scanFolder } from './scanFolder.js';
import type { LocalFile } from './scanFolder.js';

export interface PushOptions {
    backend: LinearDocsBackend;
    store: StateStore;
    /** The state loaded under the sync lock; left untouched, the new one is `PushReport.state` (already saved). */
    state: SyncState;
    documentsDir: string;
    /** Epoch milliseconds; no file is started after it, except the first. */
    deadline: number;
    /** Pushes this one file (relative to the documents folder) instead of every changed one. */
    only?: string;
    now?: () => number;
}

/** Every path is relative to the documents folder. */
export interface PushReport {
    /** The state after the push, as saved. */
    state: SyncState;
    /** Files created as new Linear documents. */
    created: string[];
    updated: string[];
    /** Files the push rewrote (the new `linear:` id, Linear's Markdown, a merge): the agent re-reads them before editing. */
    rewritten: string[];
    /** Files holding conflict markers: never sent until the agent resolves them. */
    conflicts: string[];
    skipped: PushSkip[];
    /** The deadline came first; the rest waits for the next push. */
    stoppedAtDeadline: boolean;
}

export interface PushSkip {
    path: string;
    reason: string;
}

/** A record as Linear has it now: a document, or a project whose overview a file mirrors. */
type Remote = { kind: 'document'; document: LinearDocument } | { kind: 'overview'; project: LinearProject };

/**
 * Sends local edits to Linear; the caller holds the sync lock. Only text is sent: an edited document or project
 * overview is updated, a new file in a folder naming a container (or a page's folder) is created there, and nothing
 * is ever deleted, moved or shared. A record changed in Linear since the file last agreed with it is merged first
 * (`git merge-file` against the stored base); an overlap leaves conflict markers and sends nothing. After every write
 * the file and the base become what Linear stored, so the next pull sees no change; the file only while it still
 * holds what was sent. A document's `updatedAt` is moved after its text is sent, so other people's incremental pulls
 * find the change.
 */
export async function push(options: PushOptions): Promise<PushReport> {
    const { backend, store, documentsDir } = options;
    const now = options.now ?? Date.now;
    const state = structuredClone(options.state);
    const report: PushReport = {
        state,
        created: [],
        updated: [],
        rewritten: [],
        conflicts: [],
        skipped: [],
        stoppedAtDeadline: false,
    };

    // A create whose answer was lost and that a pull found in Linear since is no longer pending.
    state.pendingCreates = state.pendingCreates.filter(id => state.files[id] == null);
    const holders = new Map<string, LocalFile[]>();
    let readOnly = new Map<string, FileState>();
    let folders: Map<string, LinearDocumentPlacement> | null = null;

    try {
        const files = await scanFolder(documentsDir);
        for (const file of files) {
            if (file.id != null) {
                holders.set(file.id, [...(holders.get(file.id) ?? []), file]);
            }
        }
        readOnly = new Map(
            Object.values(state.files)
                .filter(file => file.kind === 'updates' || file.kind === 'comments')
                .map(file => [file.path, file]),
        );

        const selected = files
            .filter(file => options.only == null || file.path === options.only)
            .toSorted((a, b) => pathDepth(a.path) - pathDepth(b.path) || a.path.localeCompare(b.path));
        let started = 0;
        for (const file of selected) {
            if (started++ > 0 && now() >= options.deadline) {
                report.stoppedAtDeadline = true;
                break;
            }
            try {
                await pushFile(file);
            } catch (error) {
                if (!(error instanceof LinearApiError)) {
                    throw error;
                }
                report.skipped.push({ path: file.path, reason: error.message });
            }
        }
    } finally {
        if (JSON.stringify(state) !== JSON.stringify(options.state)) {
            await store.save(state);
        }
    }
    report.rewritten = [...new Set(report.rewritten)];
    return report;

    async function pushFile(file: LocalFile) {
        const readOnlyFile = readOnly.get(file.path);
        if (readOnlyFile != null) {
            if (file.hash !== readOnlyFile.localHash) {
                report.skipped.push({
                    path: file.path,
                    reason:
                        'This file is read-only, generated from Linear; the edit is not sent and the next pull ' +
                        'puts Linear’s version back.',
                });
            }
            return;
        }
        if (file.invalid) {
            report.skipped.push({
                path: file.path,
                reason: 'The frontmatter is invalid; nothing is sent until it is fixed.',
            });
            return;
        }
        if (file.id == null) {
            await createFromFile(file);
            return;
        }
        const known = state.files[file.id];
        if (known == null) {
            if (state.pendingCreates.includes(file.id)) {
                await createFromFile(file, file.id);
            } else {
                report.skipped.push({ path: file.path, reason: unknownId(file.id) });
            }
            return;
        }
        const holding = holders.get(file.id) ?? [];
        const owner = holding.find(candidate => candidate.path === known.path) ?? holding[0];
        if (owner !== file) {
            report.skipped.push({
                path: file.path,
                reason:
                    `It has the same \`linear:\` id as \`${owner?.path ?? known.path}\`, so it is not sent. ` +
                    'To make it a new document, remove its `linear:` line; if it is a stray copy, delete it.',
            });
            return;
        }
        if (file.hash === known.localHash) {
            return;
        }
        await updateFromFile(file, known);
    }

    async function updateFromFile(file: LocalFile, known: FileState) {
        if (hasConflictMarkers(file.content)) {
            report.conflicts.push(file.path);
            return;
        }
        const { doc } = parseDocFile(file.content, basename(file.path));
        if (doc.text.trim() === '') {
            report.skipped.push({
                path: file.path,
                reason:
                    known.kind === 'overview'
                        ? `${EMPTY_TEXT} To clear a project’s overview, do it in Linear.`
                        : `${EMPTY_TEXT} To delete the document, archive it in Linear.`,
            });
            return;
        }
        const remote = await fetchRemote(known);
        if (remote == null) {
            report.skipped.push({
                path: file.path,
                reason:
                    `The ${known.kind === 'overview' ? 'project' : 'document'} is archived in Linear or no longer ` +
                    'visible to the user, so the edit is not sent. The file stays until you delete it; save what ' +
                    'matters from it first.',
            });
            return;
        }
        const record = textOf(remote);
        const base = await store.readBase(known.id);
        const theirs = recordFile(record, doc.extra);
        if (base != null && holdsRecordText(base, record)) {
            await send(file, remote, doc);
            return;
        }

        const merged = await mergeDocument({
            ours: file.content,
            base: base ?? '',
            theirs,
            theirsAuthor: remote.kind === 'document' ? remote.document.updatedBy : 'someone',
        });
        if (merged.conflict) {
            if (!(await writeIfUnchanged(file.path, file.hash, merged.content))) {
                return;
            }
            await store.writeBase(known.id, theirs);
            state.files[known.id] = { ...known, localHash: contentHash(theirs) };
            remember(remote);
            report.conflicts.push(file.path);
            report.rewritten.push(file.path);
            return;
        }
        const mergedDoc = parseDocFile(merged.content, basename(file.path)).doc;
        const theirsDoc = parseDocFile(theirs, basename(file.path)).doc;
        // An overview sends only its text: a project's name is never changed through the file.
        if (mergedDoc.text === theirsDoc.text && (remote.kind === 'overview' || mergedDoc.title === theirsDoc.title)) {
            await settle(file.path, file.hash, remote, doc.extra);
            noteRenamedOverview(file.path, mergedDoc, record);
            return;
        }
        await send(file, remote, mergedDoc);
    }

    /** What Linear has now for a tracked file; `null` when archived or no longer visible. */
    async function fetchRemote(known: FileState): Promise<Remote | null> {
        if (known.kind === 'overview') {
            const [project] = await backend.getProjects([known.id]);
            return project == null ? null : { kind: 'overview', project };
        }
        const [document] = await backend.getDocuments([known.id]);
        return document == null ? null : { kind: 'document', document };
    }

    /** Replaces the record's text (a document's title too) with `doc`'s; `file` still holds what it held when read. */
    async function send(file: LocalFile, remote: Remote, doc: DocFile) {
        let sent: Remote;
        if (remote.kind === 'overview') {
            sent = {
                kind: 'overview',
                project: await backend.updateProject({ id: remote.project.id, content: doc.text }),
            };
        } else {
            const document = await backend.updateDocument({
                id: remote.document.id,
                title: doc.title,
                content: doc.text,
            });
            sent = { kind: 'document', document: await touch(document) };
        }
        await settle(file.path, file.hash, sent, doc.extra);
        noteRenamedOverview(file.path, doc, textOf(sent));
        report.updated.push(file.path);
    }

    /**
     * Moves the document's `updatedAt`, which a text sent through the API leaves alone, and returns the document as the
     * touch left it: its text and `updatedAt` are of one moment, so an edit made in Linear since `document` is kept
     * rather than hidden behind the newer `updatedAt`. On a failure returns `document`, whose older `updatedAt` lets the
     * next incremental pull fetch any such edit. A failure delays other people's pulls of this text until their next session starts, and when the colour could not
     * be put back either, leaves the document the touch's colour; the text is in Linear, so the push still counts and
     * the agent is told nothing.
     */
    async function touch(document: LinearDocument): Promise<LinearDocument> {
        try {
            return await backend.touchDocument({ id: document.id, color: document.color });
        } catch (error) {
            if (
                error instanceof LinearApiError ||
                error instanceof LinearNetworkError ||
                error instanceof LinearRateLimitError
            ) {
                return document;
            }
            throw error;
        }
    }

    /** Tells the agent a heading changed in an overview is not the project's new name. */
    function noteRenamedOverview(path: string, doc: DocFile, record: MirroredRecord) {
        if (state.files[record.id]?.kind === 'overview' && doc.title !== record.title) {
            report.skipped.push({
                path,
                reason:
                    'A project is never renamed through its overview, so the heading is the project’s name again; ' +
                    'its text is sent as usual. Rename the project in Linear itself.',
            });
        }
    }

    /** Creates the document for a new file; `pendingId` is the id an earlier, unfinished create used. */
    async function createFromFile(file: LocalFile, pendingId?: string) {
        const folder = dirname(file.path);
        folders ??= computeLayout({
            viewer: state.viewer ?? (state.viewer = await backend.viewer()),
            documents: Object.values(state.documents),
            projects: Object.values(state.projects),
        }).folders;
        const placement = folders.get(folder);
        if (placement == null) {
            report.skipped.push({ path: file.path, reason: unknownFolder(folder) });
            return;
        }
        if (hasConflictMarkers(file.content)) {
            report.conflicts.push(file.path);
            return;
        }
        const { doc } = parseDocFile(file.content, basename(file.path));
        if (doc.text.trim() === '') {
            report.skipped.push({
                path: file.path,
                reason: `${EMPTY_TEXT} The document is created once the file has a text.`,
            });
            return;
        }
        const id = pendingId ?? crypto.randomUUID();
        // The id is recorded, then written into the file, before Linear is asked: a create whose answer is lost
        // is sent again under the same id, so it never makes a second document.
        if (!state.pendingCreates.includes(id)) {
            state.pendingCreates.push(id);
            await store.save(state);
        }
        let sent = file;
        if (doc.id !== id) {
            const withId = serializeDocFile({ ...doc, id });
            if (!(await writeIfUnchanged(file.path, file.hash, withId))) {
                return;
            }
            sent = { ...file, id, content: withId, hash: contentHash(withId) };
            report.rewritten.push(file.path);
        }

        let remote: LinearDocument;
        try {
            remote = await backend.createDocument({ id, title: doc.title, content: doc.text, placement });
        } catch (error) {
            const [existing] = error instanceof LinearApiError ? await backend.getDocuments([id]) : [];
            if (existing == null) {
                throw error;
            }
            await adoptCreated(sent, existing, doc.extra);
            return;
        }
        state.files[id] = { kind: 'document', id, path: file.path, localHash: '' };
        // A new document's `updatedAt` is its creation time, so incremental pulls find it without a touch.
        await settle(file.path, sent.hash, { kind: 'document', document: remote }, doc.extra);
        state.pendingCreates = state.pendingCreates.filter(pending => pending !== id);
        // The next new file's folder may be a page folder of this document.
        folders = null;
        report.created.push(file.path);
    }

    /**
     * An earlier create made the document, but its answer was lost: what Linear stored becomes the base, and the file,
     * possibly edited since, goes out as an update.
     */
    async function adoptCreated(file: LocalFile, remote: LinearDocument, extra: Record<string, unknown>) {
        const theirs = recordFile(remote, extra);
        await store.writeBase(remote.id, theirs);
        const known: FileState = { kind: 'document', id: remote.id, path: file.path, localHash: contentHash(theirs) };
        state.files[remote.id] = known;
        state.documents[remote.id] = metaOf(remote);
        state.pendingCreates = state.pendingCreates.filter(pending => pending !== remote.id);
        folders = null;
        report.created.push(file.path);
        if (file.hash !== known.localHash) {
            await updateFromFile(file, known);
        }
    }

    /**
     * Makes what Linear stored the base and the file's content (with the file's local frontmatter keys), the file
     * only while it still hashes to `startHash`; an edit made meanwhile reads as a change and goes out next time.
     */
    async function settle(path: string, startHash: string, remote: Remote, extra: Record<string, unknown>) {
        const record = textOf(remote);
        const known = state.files[record.id];
        assert(known != null, `Record ${record.id} is not tracked`);
        const content = recordFile(record, extra);
        await store.writeBase(record.id, content);
        const current = await readFileIfExists(join(documentsDir, path));
        if (current != null && contentHash(current) === startHash) {
            if (current.toString('utf8') !== content) {
                await writeFileAtomic(join(documentsDir, path), content);
                report.rewritten.push(path);
            }
        } else {
            report.skipped.push({ path, reason: 'The file changed while the push ran; sent next time.' });
        }
        state.files[record.id] = { ...known, path, localHash: contentHash(content) };
        remember(remote);
    }

    /** Keeps the record's listing as Linear now has it, so the next incremental pull does not fetch it again. */
    function remember(remote: Remote) {
        if (remote.kind === 'overview') {
            const { id, name, createdAt, updatedAt, url } = remote.project;
            state.projects[id] = { id, name, createdAt, updatedAt, url };
        } else {
            state.documents[remote.document.id] = metaOf(remote.document);
        }
    }

    async function writeIfUnchanged(path: string, startHash: string, content: string) {
        const written = await writeFileIfUnchanged(join(documentsDir, path), startHash, content);
        if (!written) {
            report.skipped.push({ path, reason: 'The file changed while the push ran; sent next time.' });
        }
        return written;
    }

    function unknownId(id: string) {
        return (
            `The sync does not know the Linear record ${id}: it is archived in Linear, no longer visible to ` +
            'the user, or the id is mistyped. To send the file as a new document, remove its `linear:` line.'
        );
    }
}

const EMPTY_TEXT = 'The text is empty, and Linear ignores an empty text, so nothing is sent.';

function unknownFolder(folder: string): string {
    const where = folder === '.' ? 'the top of the documents folder' : `\`${folder}/\``;
    const why =
        folder === OTHER_FOLDER || folder.startsWith(`${OTHER_FOLDER}/`) || folder.startsWith('shared-with-me')
            ? `${where} holds documents the user cannot create there`
            : `${where} names no Linear container`;
    return (
        `A new file is created in the place its folder names, and ${why}, so it was not sent. Put it in private/, ` +
        'workspace/, a folder that INDEX.md lists as a team, project or other container, or in the folder named ' +
        'like a document to make it that document’s page.'
    );
}

function metaOf(remote: LinearDocument) {
    const { content: _content, updatedBy: _updatedBy, color: _color, ...meta } = remote;
    return meta;
}

function textOf(remote: Remote): MirroredRecord {
    return remote.kind === 'overview' ? overviewRecord(remote.project) : remote.document;
}
