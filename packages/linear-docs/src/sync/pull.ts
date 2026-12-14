import { mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

import type {
    LinearDocsBackend,
    LinearProjectComment,
    LinearProjectMeta,
    LinearProjectUpdate,
} from '../backend/LinearDocsBackend.js';
import { parseDocFile } from '../doc/codec.js';
import { pickFreeName } from '../doc/naming.js';
import { renderProjectComments, renderProjectUpdates } from '../doc/projectEntries.js';
import { holdsRecordText, overviewRecord, recordFile } from '../doc/recordFile.js';
import type { MirroredRecord } from '../doc/recordFile.js';
import { INDEX_FILE, OTHER_FOLDER, computeLayout } from '../layout/computeLayout.js';
import type { LayoutEntry } from '../layout/computeLayout.js';
import { renderIndex } from '../layout/renderIndex.js';
import { contentHash } from '../state/contentHash.js';
import { fileKey } from '../state/StateStore.js';
import type { FileState, StateStore, SyncState } from '../state/StateStore.js';
import { isInside } from '../utils/isInside.js';
import { pathDepth } from '../utils/pathDepth.js';
import { pathExists } from '../utils/pathExists.js';
import { readTextIfExists } from '../utils/readTextIfExists.js';
import { writeFileAtomic } from '../utils/writeFileAtomic.js';
import { writeFileIfUnchanged } from '../utils/writeFileIfUnchanged.js';
import { scanFolder } from './scanFolder.js';
import type { LocalFile } from './scanFolder.js';

/**
 * `full` lists every record and fetches every body, and is the only pull that removes the files of records gone from
 * Linear. `incremental` asks only for records whose `updatedAt` moved since the last pull, and fetches only their bodies;
 * with no earlier pull it is a full one.
 */
export type PullMode = 'full' | 'incremental';

export interface PullOptions {
    backend: LinearDocsBackend;
    store: StateStore;
    /** The state loaded under the sync lock; left untouched, the new one is `PullReport.state` (already saved). */
    state: SyncState;
    documentsDir: string;
    mode: PullMode;
}

/** Every path is relative to the documents folder. */
export interface PullReport {
    /** The state after the pull, as saved. */
    state: SyncState;
    /** Whether the pull was a full pass. */
    full: boolean;
    /** Whether this pull made the mirror: no pull ever finished before it, and it wrote files. */
    mirrorCreated: boolean;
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
 * How far before the last pull's cursor an incremental pull asks, so a record Linear wrote while that pull listed is
 * still found; the `updatedAt` kept in the state stops it from being fetched twice.
 */
const OVERLAP_MS = 10 * 60 * 1000;

/**
 * Brings Linear into the documents folder; the caller holds the sync lock. Every file's path is computed from where
 * its record lives in Linear: a file renamed, moved or deleted locally goes back, one whose record moved or was
 * renamed in Linear follows it. A file with unsent edits is never overwritten, moved or removed: the push merges
 * Linear's changes into it. A full pull fetches every body, as Linear's `updatedAt` does not move when a text is
 * changed through the API; an incremental one relies on every push moving it. Only a full pull removes the file of a
 * record missing from its complete listing. `INDEX.md` is regenerated every time.
 */
export async function pull(options: PullOptions): Promise<PullReport> {
    const { backend, store, documentsDir } = options;
    const previous = options.state;
    const state = structuredClone(previous);
    const full = options.mode === 'full' || previous.cursor == null || previous.viewer == null;
    const report: PullReport = {
        state,
        full,
        mirrorCreated: false,
        written: [],
        moved: [],
        restored: [],
        removed: [],
        kept: [],
        other: [],
    };

    try {
        const since = full ? {} : { updatedAfter: earlier(previous.cursor, OVERLAP_MS) };
        const viewer = full || previous.viewer == null ? await backend.viewer() : previous.viewer;
        const listedDocuments = await backend.listDocuments(since);
        const listedProjects = await backend.listProjects(since);
        const listedUpdates = await backend.listProjectUpdates(since);
        const listedComments = await backend.listProjectComments(since);

        const changedDocuments = new Set(
            listedDocuments.filter(document => isChanged(previous.documents, document)).map(document => document.id),
        );
        const changedProjects = new Set(
            listedProjects.filter(project => isChanged(previous.projects, project)).map(project => project.id),
        );
        const documents = full ? listedDocuments : Object.values({ ...previous.documents, ...byId(listedDocuments) });
        const projects = full ? listedProjects : Object.values({ ...previous.projects, ...byId(listedProjects) });
        const entries = full
            ? {
                  projectIds: new Set(projects.map(project => project.id)),
                  updates: listedUpdates,
                  comments: listedComments,
              }
            : await changedProjectEntries([...listedUpdates, ...listedComments], changedProjects);
        const rendered = renderProjectEntries(
            projects.filter(project => entries.projectIds.has(project.id)),
            entries,
        );
        const layout = computeLayout({ viewer, documents, projects });
        const local = await scanFolder(documentsDir);
        const holders = new Map<string, LocalFile[]>();
        for (const file of local) {
            if (file.id != null) {
                holders.set(file.id, [...(holders.get(file.id) ?? []), file]);
            }
        }

        const bodies = await fetchBodies(
            [...layout.entries.values()].filter(
                entry =>
                    full ||
                    (entry.kind === 'document' && changedDocuments.has(entry.id)) ||
                    (entry.kind === 'overview' && changedProjects.has(entry.id)),
            ),
        );

        const ordered = [...layout.entries.values()].toSorted(
            (a, b) => pathDepth(a.path) - pathDepth(b.path) || a.path.localeCompare(b.path),
        );
        for (const entry of ordered) {
            switch (entry.kind) {
                case 'document':
                case 'overview':
                    await placeEditable(entry, bodies.get(entry.key), holders.get(entry.id) ?? []);
                    break;
                case 'updates':
                case 'comments':
                    await placeReadOnly(entry, rendered.get(entry.key));
                    break;
            }
        }

        // Only once every file is in place: a pull that fails before keeps the old `updatedAt`s, so the next one
        // fetches again what this one did not write.
        state.viewer = viewer;
        state.documents = Object.fromEntries(documents.map(document => [document.id, document]));
        state.projects = Object.fromEntries(projects.map(project => [project.id, project]));
        const listedEntries = [...entries.updates, ...entries.comments].map((entry): [string, string] => [
            entry.id,
            entry.updatedAt,
        ]);
        state.entries = full
            ? Object.fromEntries(listedEntries)
            : { ...previous.entries, ...Object.fromEntries(listedEntries) };

        if (full) {
            await dropVanished(new Set(layout.entries.keys()), holders);
        }
        await writeIndex(layout.entries.values());
        state.cursor = latest([
            ...(full ? [] : [previous.cursor]),
            ...[...listedDocuments, ...listedProjects, ...listedUpdates, ...listedComments].map(
                record => record.updatedAt,
            ),
        ]);
        report.mirrorCreated = previous.cursor == null && report.written.length > 0;
    } finally {
        if (JSON.stringify(state) !== JSON.stringify(previous)) {
            await store.save(state);
        }
    }
    return report;

    /**
     * Every update and comment of the projects that changed, or whose updates or comments did: a project's file holds
     * all of them, so a changed one means listing them all.
     */
    async function changedProjectEntries(
        listed: (LinearProjectUpdate | LinearProjectComment)[],
        changedProjects: Set<string>,
    ): Promise<ProjectEntries> {
        const projectIds = [
            ...new Set([
                ...changedProjects,
                ...listed.filter(entry => previous.entries[entry.id] !== entry.updatedAt).map(entry => entry.projectId),
            ]),
        ];
        if (projectIds.length === 0) {
            return { projectIds: new Set(), updates: [], comments: [] };
        }
        return {
            projectIds: new Set(projectIds),
            updates: await backend.listProjectUpdates({ projectIds }),
            comments: await backend.listProjectComments({ projectIds }),
        };
    }

    /** The bodies of these documents and project overviews. */
    async function fetchBodies(layoutEntries: LayoutEntry[]) {
        const documentIds: string[] = [];
        const projectIds: string[] = [];
        for (const entry of layoutEntries) {
            if (entry.kind === 'document') {
                documentIds.push(entry.id);
            } else if (entry.kind === 'overview') {
                projectIds.push(entry.id);
            }
        }
        const bodies = new Map<string, MirroredRecord>();
        for (const document of await backend.getDocuments(documentIds)) {
            bodies.set(document.id, document);
        }
        for (const project of await backend.getProjects(projectIds)) {
            bodies.set(project.id, overviewRecord(project));
        }
        return bodies;
    }

    /** A document or an overview: put where the layout says, with Linear's content unless it holds unsent edits. */
    async function placeEditable(entry: LayoutEntry, remote: MirroredRecord | undefined, holding: LocalFile[]) {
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
        };
        state.files[entry.key] = { ...tracked, path };
        if (remote == null) {
            return;
        }
        const base = known == null ? null : await store.readBase(entry.key);
        if (base != null && holdsRecordText(base, remote)) {
            return;
        }

        const extra = parseDocFile(current.content, basename(current.path)).doc.extra;
        const theirs = recordFile(remote, extra);
        if (unsent && current.content !== theirs) {
            if (known == null) {
                // A file holding the id with no state at all: what it last agreed with Linear is unknown, so no
                // base is kept and the push merges the two as if both were new, never sending the file over Linear's.
                state.files[entry.key] = { ...tracked, path, localHash: contentHash(theirs) };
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
        state.files[entry.key] = { ...tracked, path, localHash: contentHash(theirs) };
    }

    /**
     * `updates.md` or `comments.md`: always Linear's, so a local edit is overwritten. Without `content` (an incremental
     * pull leaves an unchanged project's out) the file only follows its project's folder.
     */
    async function placeReadOnly(entry: LayoutEntry, content: string | undefined) {
        const known = state.files[entry.key];
        if (content == null) {
            if (known != null && known.path !== entry.path && (await pathExists(join(documentsDir, known.path)))) {
                state.files[entry.key] = { ...known, path: await moveFile(known.path, entry.path) };
            }
            return;
        }
        const path = known?.path === entry.path ? entry.path : await freePath(entry.path, known?.path);
        if (known != null && known.path !== path) {
            await rm(join(documentsDir, known.path), { force: true });
            await removeEmptyFolders(dirname(join(documentsDir, known.path)));
        }
        const current = await readTextIfExists(join(documentsDir, path));
        if (current !== content) {
            await writeFileAtomic(join(documentsDir, path), content);
            const editedHere = current == null || contentHash(current) !== known?.localHash;
            (known?.path === path && editedHere ? report.restored : report.written).push(path);
        }
        state.files[entry.key] = { kind: entry.kind, id: entry.id, path, localHash: contentHash(content) };
    }

    /** Files whose record the complete listing no longer has. One with unsent edits stays. */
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
        const present: LayoutEntry[] = [];
        for (const entry of layoutEntries) {
            const file = state.files[entry.key];
            if (file != null) {
                present.push({ ...entry, path: file.path });
            }
        }
        const content = renderIndex(present);
        const path = join(documentsDir, INDEX_FILE);
        if ((await readTextIfExists(path)) !== content) {
            await writeFileAtomic(path, content);
        }
    }

    async function moveFile(from: string, to: string) {
        const target = await freePath(to, from);
        if (target === from) {
            return from;
        }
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

    /**
     * `path`, or the first free `name-2.md` style name in its folder when a file already sits there; `own`, the file's
     * current path, counts as free, so a file already at its free name keeps it.
     */
    async function freePath(path: string, own?: string) {
        if (!(await pathExists(join(documentsDir, path)))) {
            return path;
        }
        const folder = dirname(path);
        const names = await readdir(join(documentsDir, folder)).catch(() => []);
        const taken = own != null && dirname(own) === folder ? names.filter(name => name !== basename(own)) : names;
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

/** The updates and comments of some projects: every one of each. */
interface ProjectEntries {
    projectIds: Set<string>;
    updates: LinearProjectUpdate[];
    comments: LinearProjectComment[];
}

/** The `updates.md` and `comments.md` of these projects, by file key. */
function renderProjectEntries(projects: LinearProjectMeta[], entries: ProjectEntries) {
    const rendered = new Map<string, string>();
    for (const project of projects) {
        rendered.set(
            fileKey('updates', project.id),
            renderProjectUpdates(project.name, ofProject(entries.updates, project.id)),
        );
        rendered.set(
            fileKey('comments', project.id),
            renderProjectComments(project.name, ofProject(entries.comments, project.id)),
        );
    }
    return rendered;
}

function ofProject<T extends LinearProjectUpdate | LinearProjectComment>(entries: T[], projectId: string): T[] {
    return entries.filter(entry => entry.projectId === projectId);
}

function isChanged(known: Record<string, { updatedAt: string }>, record: { id: string; updatedAt: string }): boolean {
    return known[record.id]?.updatedAt !== record.updatedAt;
}

function byId<T extends { id: string }>(records: T[]): Record<string, T> {
    return Object.fromEntries(records.map(record => [record.id, record]));
}

/** The ISO time `ms` before `iso`. */
function earlier(iso: string | undefined, ms: number): string | undefined {
    return iso == null ? undefined : new Date(Date.parse(iso) - ms).toISOString();
}

/** The latest of these ISO times, all in Linear's format, so they order as strings. */
function latest(times: (string | undefined)[]): string | undefined {
    let result: string | undefined;
    for (const time of times) {
        if (time != null && (result == null || time > result)) {
            result = time;
        }
    }
    return result;
}
