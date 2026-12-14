import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { assertNever } from '@nzyme/utils/assertNever.js';

import type { LinearDocumentMeta, LinearProjectMeta, LinearViewer } from '../backend/LinearDocsBackend.js';
import { readTextIfExists } from '../utils/readTextIfExists.js';
import { LockLostError, acquireLock, tryAcquireLock } from './lock.js';
import type { AcquireLockOptions, LockHandle } from './lock.js';
import { writeFileAtomic } from '../utils/writeFileAtomic.js';

/**
 * What a mirrored file holds: a document, a project's overview, or a project's read-only updates or comments.
 * Documents and overviews carry their record's id in the `linear:` frontmatter key and are edited by the agent.
 */
export type FileKind = 'document' | 'overview' | 'updates' | 'comments';

/** What the sync remembers about one mirrored file. */
export interface FileState {
    kind: FileKind;
    /** The document's id, or the project's for the other kinds. */
    id: string;
    /** Relative to the documents folder. */
    path: string;
    /** Hash of the file as the sync last wrote or read it; a different hash means a local edit. */
    localHash: string;
    /**
     * Linear's `updatedAt` of the record when the file was last written; empty for the read-only kinds. It moves on a
     * title or place change but not on a text change, so it only tells an incremental pull what to fetch.
     */
    updatedAt: string;
    /** Hash of Linear's version an open conflict was merged against. */
    conflictWith?: string;
}

/** The newest `updatedAt` seen per listing, where the next incremental pull starts. */
export interface PullCursors {
    documents?: string;
    projects?: string;
    updates?: string;
    comments?: string;
}

export interface SyncState {
    version: 1;
    /** Linear's documents as last listed, by id; the layout is computed from them. */
    documents: Record<string, LinearDocumentMeta>;
    projects: Record<string, LinearProjectMeta>;
    /** By `fileKey`. */
    files: Record<string, FileState>;
    /**
     * Ids generated for new files, recorded before the create is sent and dropped once tracked: a file carrying one
     * is created under it, so a create whose answer was lost is retried, never made twice.
     */
    pendingCreates: string[];
    viewer?: LinearViewer;
    cursors: PullCursors;
    /** ISO time the last full pass finished. */
    lastFullPass: string | null;
    /** ISO time the hook last pulled (or tried to); the prompt hook pulls at most once a minute. */
    lastPullAt?: string;
    /** Per message kind, the `session_id`s already told. */
    toldSessions: Record<string, string[]>;
}

/** `state.json` exists but cannot be used. It is never replaced: it holds the merge bases' bookkeeping. */
export class StateCorruptError extends Error {
    constructor(
        readonly path: string,
        reason: string,
    ) {
        super(`Sync state ${path} is unreadable: ${reason}`);
        this.name = 'StateCorruptError';
    }
}

/**
 * The key of a mirrored file in `SyncState.files`: a document's or a project's overview id, as its `linear:` key
 * names it; the read-only kinds are prefixed, as they share the project's id.
 * @__NO_SIDE_EFFECTS__
 */
export function fileKey(kind: FileKind, id: string): string {
    switch (kind) {
        case 'document':
        case 'overview':
            return id;
        case 'updates':
        case 'comments':
            return `${kind}-${id}`;
        default:
            return assertNever(kind);
    }
}

/**
 * The state directory shared by every worktree of one clone: `state.json`, `base/<key>.md` and `lock`. While this
 * store holds the lock, a save first checks the claim is still its own, so a run whose lock another process took over
 * never overwrites that process's state.
 */
export class StateStore {
    readonly lockPath: string;
    private readonly statePath: string;
    private readonly baseDir: string;
    private held: LockHandle | null = null;

    constructor(readonly dir: string) {
        this.lockPath = join(dir, 'lock');
        this.statePath = join(dir, 'state.json');
        this.baseDir = join(dir, 'base');
    }

    /** The saved state, or an empty one when none was ever saved. Throws `StateCorruptError` for a broken file. */
    async load(): Promise<SyncState> {
        const text = await readTextIfExists(this.statePath);
        if (text === null) {
            return emptyState();
        }
        let parsed: SyncState;
        try {
            parsed = JSON.parse(text) as SyncState;
        } catch (error) {
            throw new StateCorruptError(this.statePath, error instanceof Error ? error.message : 'invalid JSON');
        }
        if (parsed?.version !== 1) {
            throw new StateCorruptError(this.statePath, 'unexpected version');
        }
        return parsed;
    }

    /** Takes the sync lock unless another live process holds it; `null` while it does. */
    async tryLock(): Promise<LockHandle | null> {
        return this.hold(await tryAcquireLock(this.lockPath));
    }

    /** Waits for the sync lock up to `options.timeoutMs`; `null` when it stays held. */
    async lock(options: AcquireLockOptions): Promise<LockHandle | null> {
        return this.hold(await acquireLock(this.lockPath, options));
    }

    /** Throws `LockLostError` when this store held the lock and another process has taken it over. */
    async save(state: SyncState): Promise<void> {
        if (this.held != null && !(await this.held.isHeld())) {
            throw new LockLostError(this.lockPath);
        }
        await writeFileAtomic(this.statePath, JSON.stringify(state, null, 2));
    }

    /** The file as both sides last agreed on it, the base of a 3-way merge; `null` when none is stored. */
    async readBase(key: string): Promise<string | null> {
        return readTextIfExists(this.basePath(key));
    }

    async writeBase(key: string, content: string): Promise<void> {
        await writeFileAtomic(this.basePath(key), content);
    }

    async deleteBase(key: string): Promise<void> {
        await rm(this.basePath(key), { force: true });
    }

    private hold(handle: LockHandle | null): LockHandle | null {
        if (handle == null) {
            return null;
        }
        this.held = handle;
        return {
            isHeld: () => handle.isHeld(),
            release: async () => {
                this.held = null;
                await handle.release();
            },
        };
    }

    private basePath(key: string): string {
        if (!/^[\w-]+$/.test(key)) {
            throw new Error(`Not a file key: ${key}`);
        }
        return join(this.baseDir, `${key}.md`);
    }
}

function emptyState(): SyncState {
    return {
        version: 1,
        documents: {},
        projects: {},
        files: {},
        pendingCreates: [],
        cursors: {},
        lastFullPass: null,
        toldSessions: {},
    };
}
