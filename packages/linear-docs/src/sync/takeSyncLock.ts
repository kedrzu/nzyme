import type { LockHandle } from '../state/lock.js';
import type { Workspace } from './resolveWorkspace.js';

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
