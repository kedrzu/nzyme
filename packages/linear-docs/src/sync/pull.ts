import { mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

import type {
    LinearDocsBackend,
    LinearDocumentMeta,
    LinearProjectComment,
    LinearProjectMeta,
    LinearProjectUpdate,
} from '../backend/LinearDocsBackend.js';
import { parseDocFile } from '../doc/codec.js';
import { pickFreeName } from '../doc/naming.js';
import { renderProjectComments, renderProjectUpdates } from '../doc/projectEntries.js';
import { holdsRecordText, recordFile } from '../doc/recordFile.js';
import type { MirroredRecord } from '../doc/recordFile.js';
import { INDEX_FILE, OTHER_FOLDER, computeLayout } from '../layout/computeLayout.js';
import type { LayoutEntry } from '../layout/computeLayout.js';
import { renderIndex } from '../layout/renderIndex.js';
import { contentHash } from '../state/contentHash.js';
import { fileKey } from '../state/StateStore.js';
import type { FileState, PullCursors, StateStore, SyncState } from '../state/StateStore.js';
import { isInside } from '../utils/isInside.js';
import { pathDepth } from '../utils/pathDepth.js';
import { pathExists } from '../utils/pathExists.js';
import { readTextIfExists } from '../utils/readTextIfExists.js';
import { writeFileAtomic } from '../utils/writeFileAtomic.js';
import { writeFileIfUnchanged } from '../utils/writeFileIfUnchanged.js';
import { scanFolder } from './scanFolder.js';
import type { LocalFile } from './scanFolder.js';

export interface PullOptions {
    backend: LinearDocsBackend;
    store: StateStore;
    /** The state loaded under the sync lock; left untouched, the new one is `PullReport.state` (already saved). */
    state: SyncState;
    documentsDir: string;
    /**
     * `incremental` lists only what changed after the cursors; `full` (also forced until a first full pass finished)
     * lists everything, and only it removes files of records gone from Linear.
     */
    mode: 'incremental' | 'full';
    /** Epoch milliseconds; no file is started after it, except the first. */
    deadline: number;
    now?: () => number;
}

/** Every path is relative to the documents folder. */
export interface PullReport {
    /** The state after the pull, as saved. */
    state: SyncState;
    /** Files created or rewritten from Linear. */
    written: string[];
    /** Files renamed or moved to follow their record in Linear, or put back where Linear has them. */
    moved: PullMove[];
    /** Files deleted or edited locally (a read-only one) and put back. */
    restored: string[];
    /** Files deleted because their record was archived in Linear or is no longer visible. */
    removed: string[];
    /** Files left as they are because they hold unsent edits. */
    kept: PullNote[];
    /** Files written into `other/`: their container is of a kind the sync does not know. */
    other: string[];
    /** The deadline came first; the rest waits for the next pull (the cursors did not advance). */
    stoppedAtDeadline: boolean;
}

export interface PullMove {
    from: string;
    to: string;
}

export interface PullNote {
    path: string;
    reason: string;
}

/**
 * Brings Linear into the documents folder; the caller holds the sync lock. Every file's path is computed from where
 * its record lives in Linear: a file renamed, moved or deleted locally goes back, one whose record moved or was
 * renamed in Linear follows it. A file with unsent edits is never overwritten, moved or removed: the push merges
 * Linear's changes into it. Only a full pass, whose listing is complete, removes files of records gone from Linear.
 * `INDEX.md` is regenerated every time.
 */
export async function pull(options: PullOptions): Promise<PullReport> {
    const { backend, store, documentsDir } = options;
    const now = options.now ?? Date.now;
    const state = structuredClone(options.state);
    const report: PullReport = {
        state,
        written: [],
        moved: [],
        restored: [],
        removed: [],
        kept: [],
        other: [],
        stoppedAtDeadline: false,
    };
    const full = options.mode === 'full' || state.lastFullPass == null;
    const cursors: PullCursors = full ? {} : state.cursors;

    try {
        if (full || state.viewer == null) {
            state.viewer = await backend.viewer();
        }
        const viewer = state.viewer;
        const listedDocuments = await backend.listDocuments({ updatedAfter: cursors.documents });
        const listedProjects = await backend.listProjects({ updatedAfter: cursors.projects });
        const entries = await listProjectEntries(listedProjects);

        const documents = byId(listedDocuments, full ? {} : state.documents);
        const projects = byId(listedProjects, full ? {} : state.projects);
        const layout = computeLayout({
            viewer,
            documents: Object.values(documents),
            projects: Object.values(projects),
        });
        const local = await scanFolder(documentsDir);
        const holders = new Map<string, LocalFile[]>();
        for (const file of local) {
            if (file.id != null) {
                holders.set(file.id, [...(holders.get(file.id) ?? []), file]);
            }
        }

        const bodies = await fetchBodies(layout.entries.values(), documents, projects, holders);
        state.documents = documents;
        state.projects = projects;

        const ordered = [...layout.entries.values()].toSorted(
            (a, b) => pathDepth(a.path) - pathDepth(b.path) || a.path.localeCompare(b.path),
        );
        let started = 0;
        for (const entry of ordered) {
            if (started++ > 0 && now() >= options.deadline) {
                report.stoppedAtDeadline = true;
                break;
            }
            switch (entry.kind) {
                case 'document':
                case 'overview':
                    await placeEditable(entry, bodies.get(entry.key), holders.get(entry.id) ?? []);
                    break;
                case 'updates':
                case 'comments':
                    await placeReadOnly(entry, entries.rendered.get(entry.key));
                    break;
            }
        }

        if (!report.stoppedAtDeadline) {
            if (full) {
                await dropVanished(new Set(layout.entries.keys()), holders);
                state.lastFullPass = new Date(now()).toISOString();
            }
            state.cursors = {
                documents: newest(cursors.documents, listedDocuments),
                projects: newest(cursors.projects, listedProjects),
                updates: newest(cursors.updates, entries.changedUpdates),
                comments: newest(cursors.comments, entries.changedComments),
            };
        }
        await writeIndex(layout.entries.values());
    } finally {
        if (JSON.stringify(state) !== JSON.stringify(options.state)) {
            await store.save(state);
        }
    }
    return report;

    /**
     * The updates and comments to regenerate files from: every project's on a full pass; otherwise those of the
     * projects with a changed update, comment or name, listed whole, as a file holds all of a project's entries.
     */
    async function listProjectEntries(listedProjects: LinearProjectMeta[]) {
        const changedUpdates = await backend.listProjectUpdates({ updatedAfter: cursors.updates });
        const changedComments = await backend.listProjectComments({ updatedAfter: cursors.comments });
        let updates = changedUpdates;
        let comments = changedComments;
        let projectIds: string[];
        if (full) {
            projectIds = listedProjects.map(project => project.id);
        } else {
            projectIds = [
                ...new Set([
                    ...changedUpdates.map(update => update.projectId),
                    ...changedComments.map(comment => comment.projectId),
                    ...listedProjects.map(project => project.id),
                ]),
            ];
            if (projectIds.length > 0) {
                updates = await backend.listProjectUpdates({ projectIds });
                comments = await backend.listProjectComments({ projectIds });
            }
        }
        const rendered = new Map<string, string>();
        for (const id of projectIds) {
            const name = listedProjects.find(project => project.id === id)?.name ?? state.projects[id]?.name;
            if (name == null) {
                continue;
            }
            rendered.set(fileKey('updates', id), renderProjectUpdates(name, ofProject(updates, id)));
            rendered.set(fileKey('comments', id), renderProjectComments(name, ofProject(comments, id)));
        }
        return { rendered, changedUpdates, changedComments };
    }

    /** The bodies of the records whose file is missing locally or that changed in Linear since the file was written. */
    async function fetchBodies(
        layoutEntries: Iterable<LayoutEntry>,
        documents: Record<string, LinearDocumentMeta>,
        projects: Record<string, LinearProjectMeta>,
        holders: Map<string, LocalFile[]>,
    ) {
        const documentIds: string[] = [];
        const projectIds: string[] = [];
        for (const entry of layoutEntries) {
            const known = state.files[entry.key];
            const updatedAt =
                entry.kind === 'document' ? documents[entry.id]?.updatedAt : projects[entry.id]?.updatedAt;
            // A full pass fetches every body: Linear's `updatedAt` does not move when only the text changes.
            const stale = full || known == null || known.updatedAt !== updatedAt || !holders.has(entry.id);
            if (entry.kind === 'document' && stale) {
                documentIds.push(entry.id);
            } else if (entry.kind === 'overview' && stale) {
                projectIds.push(entry.id);
            }
        }
        const bodies = new Map<string, MirroredRecord & { updatedAt: string }>();
        for (const document of await backend.getDocuments(documentIds)) {
            bodies.set(document.id, document);
        }
        for (const project of await backend.getProjects(projectIds)) {
            bodies.set(project.id, {
                id: project.id,
                title: project.name,
                content: project.content,
                updatedAt: project.updatedAt,
            });
        }
        return bodies;
    }

    /** A document or an overview: put where the layout says, with Linear's content unless it holds unsent edits. */
    async function placeEditable(
        entry: LayoutEntry,
        remote: (MirroredRecord & { updatedAt: string }) | undefined,
        holding: LocalFile[],
    ) {
        const known = state.files[entry.key];
        const current = holding.find(file => file.path === known?.path) ?? holding[0];

        if (current == null) {
            const base = await store.readBase(entry.key);
            const extra = base == null ? {} : parseDocFile(base, basename(entry.path)).doc.extra;
            const content = remote == null ? base : recordFile(remote, extra);
            if (content == null) {
                return;
            }
            const path = await freePath(entry.path);
            await writeFileAtomic(join(documentsDir, path), content);
            await store.writeBase(entry.key, content);
            state.files[entry.key] = {
                kind: entry.kind,
                id: entry.id,
                path,
                localHash: contentHash(content),
                updatedAt: remote?.updatedAt ?? known?.updatedAt ?? '',
            };
            (known == null ? report.written : report.restored).push(path);
            noteOther(path);
            return;
        }

        const unsent = known == null || current.hash !== known.localHash;
        let path = current.path;
        if (path !== entry.path) {
            if (unsent) {
                report.kept.push({
                    path,
                    reason: `Linear has it at \`${entry.path}\`; it moves there once its edits are sent.`,
                });
            } else {
                path = await moveFile(path, entry.path);
            }
        }
        const tracked: FileState = known ?? {
            kind: entry.kind,
            id: entry.id,
            path,
            localHash: current.hash,
            updatedAt: '',
        };
        state.files[entry.key] = { ...tracked, path };
        if (remote == null) {
            return;
        }
        const base = known == null ? null : await store.readBase(entry.key);
        if (base != null && holdsRecordText(base, remote)) {
            state.files[entry.key] = { ...tracked, path, updatedAt: remote.updatedAt };
            return;
        }

        const extra = parseDocFile(current.content, basename(current.path)).doc.extra;
        const theirs = recordFile(remote, extra);
        if (unsent && current.content !== theirs) {
            if (known == null) {
                // A file holding the id with no state at all: what it last agreed with Linear is unknown.
                await store.writeBase(entry.key, theirs);
                state.files[entry.key] = {
                    ...tracked,
                    path,
                    updatedAt: remote.updatedAt,
                    localHash: contentHash(theirs),
                };
            }
            if (!report.kept.some(note => note.path === path)) {
                report.kept.push({ path, reason: 'Changed in Linear and here; merged when it is sent.' });
            }
            return;
        }
        if (current.content !== theirs) {
            if (!(await writeFileIfUnchanged(join(documentsDir, path), current.hash, theirs))) {
                report.kept.push({ path, reason: 'The file changed while the pull ran.' });
                return;
            }
            report.written.push(path);
            noteOther(path);
        }
        await store.writeBase(entry.key, theirs);
        const resolved: FileState = { ...tracked, path, updatedAt: remote.updatedAt, localHash: contentHash(theirs) };
        delete resolved.conflictWith;
        state.files[entry.key] = resolved;
    }

    /** `updates.md` or `comments.md`: always Linear's, so a local edit is overwritten. */
    async function placeReadOnly(entry: LayoutEntry, rendered: string | undefined) {
        const known = state.files[entry.key];
        const content = rendered ?? (await store.readBase(entry.key));
        if (content == null) {
            return;
        }
        if (known != null && known.path !== entry.path) {
            await rm(join(documentsDir, known.path), { force: true });
            await removeEmptyFolders(dirname(join(documentsDir, known.path)));
        }
        const path = known?.path === entry.path ? entry.path : await freePath(entry.path);
        const current = await readTextIfExists(join(documentsDir, path));
        if (current !== content) {
            await writeFileAtomic(join(documentsDir, path), content);
            const editedHere = current == null || contentHash(current) !== known?.localHash;
            (known?.path === path && editedHere ? report.restored : report.written).push(path);
        }
        if (rendered != null) {
            await store.writeBase(entry.key, content);
        }
        state.files[entry.key] = {
            kind: entry.kind,
            id: entry.id,
            path,
            localHash: contentHash(content),
            updatedAt: '',
        };
    }

    /** Full pass only: files whose record the complete listing no longer has. One with unsent edits stays. */
    async function dropVanished(present: Set<string>, holders: Map<string, LocalFile[]>) {
        for (const [key, known] of Object.entries(state.files)) {
            if (present.has(key)) {
                continue;
            }
            const editable = known.kind === 'document' || known.kind === 'overview';
            const holding = editable ? (holders.get(known.id) ?? []) : [];
            const file = holding.find(candidate => candidate.path === known.path) ?? holding[0];
            if (file != null && file.hash !== known.localHash) {
                report.kept.push({
                    path: file.path,
                    reason:
                        'Archived in Linear or no longer visible to the user, but it holds unsent edits; ' +
                        'it is no longer synced. Save what matters from it, then delete it.',
                });
            } else {
                const path = file?.path ?? known.path;
                if (await pathExists(join(documentsDir, path))) {
                    await rm(join(documentsDir, path), { force: true });
                    if (editable) {
                        report.removed.push(path);
                    }
                }
                await removeEmptyFolders(dirname(join(documentsDir, path)));
            }
            delete state.files[key];
            await store.deleteBase(key);
        }
    }

    async function writeIndex(layoutEntries: Iterable<LayoutEntry>) {
        const present = [...layoutEntries].filter(entry => state.files[entry.key] != null);
        const content = renderIndex(present);
        const path = join(documentsDir, INDEX_FILE);
        if ((await readTextIfExists(path)) !== content) {
            await writeFileAtomic(path, content);
        }
    }

    async function moveFile(from: string, to: string) {
        const target = await freePath(to);
        await mkdir(dirname(join(documentsDir, target)), { recursive: true });
        await rename(join(documentsDir, from), join(documentsDir, target));
        await removeEmptyFolders(dirname(join(documentsDir, from)));
        report.moved.push({ from, to: target });
        return target;
    }

    function noteOther(path: string) {
        if (path.startsWith(`${OTHER_FOLDER}/`)) {
            report.other.push(path);
        }
    }

    /** `path`, or the first free `name-2.md` style name in its folder when a file already sits there. */
    async function freePath(path: string) {
        if (!(await pathExists(join(documentsDir, path)))) {
            return path;
        }
        const folder = dirname(path);
        const taken = await readdir(join(documentsDir, folder)).catch(() => []);
        const name = pickFreeName(basename(path, '.md'), taken, '.md');
        return folder === '.' ? name : `${folder}/${name}`;
    }

    /** Removes `folder` and its parents while they are empty, never the documents folder itself. */
    async function removeEmptyFolders(folder: string) {
        for (let current = folder; isInside(documentsDir, current); current = dirname(current)) {
            try {
                await rmdir(current);
            } catch (error) {
                if (!isErrorCode(error, 'ENOENT')) {
                    return;
                }
            }
        }
    }
}

function byId<T extends { id: string }>(listed: T[], known: Record<string, T>): Record<string, T> {
    const result = { ...known };
    for (const item of listed) {
        result[item.id] = item;
    }
    return result;
}

function ofProject<T extends LinearProjectUpdate | LinearProjectComment>(entries: T[], projectId: string): T[] {
    return entries.filter(entry => entry.projectId === projectId);
}

/** The newest `updatedAt` among `listed`, or the old cursor when none is newer. */
function newest(cursor: string | undefined, listed: { updatedAt: string }[]): string | undefined {
    let result = cursor;
    for (const item of listed) {
        if (result == null || item.updatedAt > result) {
            result = item.updatedAt;
        }
    }
    return result;
}
