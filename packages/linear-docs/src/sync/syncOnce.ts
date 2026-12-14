import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { pathExists } from '../utils/pathExists.js';
import { pull } from './pull.js';
import type { PullReport } from './pull.js';
import { push } from './push.js';
import type { PushReport } from './push.js';
import type { Workspace } from './resolveWorkspace.js';

/** Epoch milliseconds after which each step starts no new file; leave a step out to skip it. */
export interface SyncDeadlines {
    pull?: number;
    push?: number;
}

export interface SyncOnceOptions {
    backend: LinearDocsBackend;
    workspace: Workspace;
    /** `full` makes the pull a full pass. */
    mode: 'incremental' | 'full';
    deadlines: SyncDeadlines;
    /** Pushes only this file (relative to the documents folder). */
    only?: string;
    /** Filled step by step, so a run that throws midway still tells what it did. */
    run: SyncRun;
    now?: () => number;
}

/** What one sync run did, step by step. */
export interface SyncRun {
    pull?: PullReport;
    push?: PushReport;
    /** Set when nothing ran because the documents folder is gone while the state tracks files in it. */
    folderMissing?: boolean;
}

/**
 * Runs the pull and then the push, each on the state the previous one saved; the caller holds the sync lock. With the
 * documents folder gone while files are tracked nothing runs: a pull would rebuild the whole folder where the user may
 * have removed it on purpose, so the agent is told instead.
 */
export async function syncOnce(options: SyncOnceOptions): Promise<void> {
    const { backend, workspace, deadlines, run } = options;
    const { store, documentsDir } = workspace;

    if (!(await pathExists(documentsDir))) {
        const state = await store.load();
        if (Object.keys(state.files).length > 0) {
            run.folderMissing = true;
            return;
        }
    }
    if (deadlines.pull != null) {
        run.pull = await pull({
            backend,
            store,
            state: await store.load(),
            documentsDir,
            mode: options.mode,
            deadline: deadlines.pull,
            now: options.now,
        });
    }
    if (deadlines.push != null) {
        run.push = await push({
            backend,
            store,
            state: await store.load(),
            documentsDir,
            deadline: deadlines.push,
            only: options.only,
            now: options.now,
        });
    }
}
