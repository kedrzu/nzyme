import { basename, dirname, join } from 'node:path';

import { assert } from '@nzyme/utils/assert.js';

import { LinearApiError } from '../backend/errors.js';
import type { LinearDocsBackend, LinearDocument, LinearDocumentPlacement } from '../backend/LinearDocsBackend.js';
import { parseDocFile, serializeDocFile } from '../doc/codec.js';
import type { DocFile } from '../doc/codec.js';
import { holdsRecordText, recordFile } from '../doc/recordFile.js';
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

/**
 * Sends local edits to Linear; the caller holds the sync lock. Only text is sent: an edited document is updated, a new
 * file in a folder naming a container (or a page's folder) is created there, and nothing is ever deleted, moved or
 * shared. A document changed in Linear since the file last agreed with it is merged first (`git merge-file` against
 * the stored base); an overlap leaves conflict markers and sends nothing. After every write the file and the base
 * become what Linear stored, so the next pull sees no change; the file only while it still holds what was sent.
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
        if (known.kind === 'overview') {
            report.skipped.push({
                path: file.path,
                reason: 'A project overview is not sent to Linear yet; the edit stays local.',
            });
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
                reason: `${EMPTY_TEXT} To delete the document, archive it in Linear.`,
            });
            return;
        }
        const [remote] = await backend.getDocuments([known.id]);
        if (remote == null) {
            report.skipped.push({
                path: file.path,
                reason:
                    'The document is archived in Linear or no longer visible to the user, so the edit is not sent. ' +
                    'The file stays until you delete it; save what matters from it first.',
            });
            return;
        }
        const base = await store.readBase(known.id);
        const theirs = recordFile(remote, doc.extra);
        if (base != null && holdsRecordText(base, remote)) {
            await send(file, known.id, doc);
            return;
        }

        const merged = await mergeDocument({
            ours: file.content,
            base: base ?? '',
            theirs,
            theirsAuthor: remote.updatedBy,
        });
        if (merged.conflict) {
            if (!(await writeIfUnchanged(file.path, file.hash, merged.content))) {
                return;
            }
            await store.writeBase(known.id, theirs);
            state.files[known.id] = { ...known, localHash: contentHash(theirs) };
            state.documents[remote.id] = metaOf(remote);
            report.conflicts.push(file.path);
            report.rewritten.push(file.path);
            return;
        }
        const mergedDoc = parseDocFile(merged.content, basename(file.path)).doc;
        if (sameText(mergedDoc, parseDocFile(theirs, basename(file.path)).doc)) {
            await settle(file.path, file.hash, remote, doc.extra);
            return;
        }
        await send(file, known.id, mergedDoc);
    }

    /** Replaces the document's title and text with `doc`'s; `file` still holds what it held when read. */
    async function send(file: LocalFile, id: string, doc: DocFile) {
        const remote = await backend.updateDocument({ id, title: doc.title, content: doc.text });
        await settle(file.path, file.hash, remote, doc.extra);
        report.updated.push(file.path);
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
        await settle(file.path, sent.hash, remote, doc.extra);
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
    async function settle(path: string, startHash: string, remote: LinearDocument, extra: Record<string, unknown>) {
        const known = state.files[remote.id];
        assert(known != null, `Document ${remote.id} is not tracked`);
        const content = recordFile(remote, extra);
        await store.writeBase(remote.id, content);
        const current = await readFileIfExists(join(documentsDir, path));
        if (current != null && contentHash(current) === startHash) {
            if (current.toString('utf8') !== content) {
                await writeFileAtomic(join(documentsDir, path), content);
                report.rewritten.push(path);
            }
        } else {
            report.skipped.push({ path, reason: 'The file changed while the push ran; sent next time.' });
        }
        state.files[remote.id] = { ...known, path, localHash: contentHash(content) };
        state.documents[remote.id] = metaOf(remote);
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

function sameText(a: DocFile, b: DocFile): boolean {
    return a.title === b.title && a.text === b.text;
}

function metaOf(remote: LinearDocument) {
    const { content: _content, updatedBy: _updatedBy, ...meta } = remote;
    return meta;
}
