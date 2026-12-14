import { join } from 'node:path';

import type { LinearDocsBackend, LinearDocumentMeta } from '../backend/LinearDocsBackend.js';
import { parseDocFile } from '../doc/codec.js';
import type { LockHandle } from '../state/lock.js';
import { readTextIfExists } from '../utils/readTextIfExists.js';
import type { Workspace } from './resolveWorkspace.js';
import { syncOnce } from './syncOnce.js';
import type { SyncRun } from './syncOnce.js';

export interface PushDocumentOptions {
    backend: LinearDocsBackend;
    workspace: Workspace;
    /** The file, relative to the documents folder. */
    path: string;
    /** How long to wait for a hook of another session to finish its run. */
    lockTimeoutMs: number;
}

/**
 * Whether the file's document is in Linear: `document` once Linear has it, with the file's text sent or with the reason
 * it was not; `reason` alone when Linear does not have it yet.
 */
export type PushDocumentResult =
    | { inLinear: true; document: LinearDocumentMeta; reason?: string }
    | { inLinear: false; reason: string };

/** Another run holds the sync lock past the wait. */
export class LinearDocsBusyError extends Error {
    constructor() {
        super('Another Linear documents sync is still running; try again in a minute.');
        this.name = 'LinearDocsBusyError';
    }
}

/** Takes the sync lock, waiting up to `timeoutMs` for another run; throws `LinearDocsBusyError` when it stays held. */
export async function takeSyncLock(workspace: Workspace, timeoutMs: number): Promise<LockHandle> {
    const lock = await workspace.store.lock({ timeoutMs });
    if (lock == null) {
        throw new LinearDocsBusyError();
    }
    return lock;
}

/**
 * Sends one file, as the `post-tool-use` hook does, but waits for the sync lock: for a program that writes a document
 * and must know it reached Linear (an import that deletes its source only then). A new file is created, an edited one
 * updated. Throws `LinearDocsBusyError` when the lock stays held, and what the backend throws for a missing sign-in.
 */
export async function pushDocument(options: PushDocumentOptions): Promise<PushDocumentResult> {
    const lock = await takeSyncLock(options.workspace, options.lockTimeoutMs);
    try {
        return await pushDocumentLocked(options);
    } finally {
        await lock.release();
    }
}

/** {@link pushDocument} for a caller already holding the sync lock. */
export async function pushDocumentLocked(
    options: Omit<PushDocumentOptions, 'lockTimeoutMs'>,
): Promise<PushDocumentResult> {
    const { workspace, path } = options;
    const run: SyncRun = {};
    await syncOnce({
        backend: options.backend,
        workspace,
        steps: { pushDeadline: Number.POSITIVE_INFINITY },
        only: path,
        run,
    });

    const content = await readTextIfExists(join(workspace.documentsDir, path));
    if (content == null) {
        return { inLinear: false, reason: 'The file does not exist.' };
    }
    const reason = reasonNotSent(run, path);
    const { id } = parseDocFile(content, path).doc;
    const state = await workspace.store.load();
    const document = id == null || state.files[id]?.kind !== 'document' ? undefined : state.documents[id];
    if (document == null) {
        return { inLinear: false, reason: reason ?? 'The document is not in Linear yet.' };
    }
    return reason == null ? { inLinear: true, document } : { inLinear: true, document, reason };
}

function reasonNotSent(run: SyncRun, path: string): string | undefined {
    if (run.folderMissing) {
        return 'The documents folder is missing.';
    }
    if (run.push?.conflicts.includes(path)) {
        return 'The file holds conflict markers.';
    }
    const skipped = run.push?.skipped.filter(skip => skip.path === path).map(skip => skip.reason) ?? [];
    return skipped.length > 0 ? skipped.join(' ') : undefined;
}
