import { appendFile, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { LinearSignInRequiredError } from '@nzyme/linear/auth/LinearSignInRequiredError.js';
import { assertNever } from '@nzyme/utils/assertNever.js';

import { LinearApiError, LinearNetworkError, LinearRateLimitError } from '../backend/errors.js';
import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { INDEX_FILE } from '../layout/computeLayout.js';
import { acquireLock, tryAcquireLock } from '../state/lock.js';
import type { LockHandle } from '../state/lock.js';
import type { StateStore, SyncState } from '../state/StateStore.js';
import { isInside } from '../utils/isInside.js';
import { resolveWorkspace } from '../sync/resolveWorkspace.js';
import type { Workspace } from '../sync/resolveWorkspace.js';
import { syncOnce } from '../sync/syncOnce.js';
import type { SyncDeadlines, SyncRun } from '../sync/syncOnce.js';
import { renderFailure, renderOffline, renderReport, renderSignInNeeded, renderStopBlock } from './messages.js';

/** The Claude Code hook events the sync runs on, as `docs hook <event>` names them. */
export const HOOK_EVENTS = ['session-start', 'prompt', 'post-tool-use', 'stop', 'session-end'] as const;

export type HookEvent = (typeof HOOK_EVENTS)[number];

export interface RunHookOptions {
    event: HookEvent;
    /** The hook's JSON input, as read from stdin; anything unreadable counts as `{}`. */
    input: string;
    /** `CLAUDE_PROJECT_DIR` when set: preferred over the input's `cwd`, which follows the agent into sub-folders. */
    projectDir?: string;
    /** Used when neither the project dir nor the input's `cwd` is known. */
    cwd: string;
    /** The documents folder, relative to the main checkout. */
    folder: string;
    /** How the agent runs the commands, e.g. `bun docs`. */
    commandHint: string;
    /** The language the agent speaks to the user, e.g. `Spanish`. */
    userLanguage?: string;
    /** The backend for one run; no request or rate-limit wait may run past `deadline` (epoch milliseconds). */
    createBackend: (deadline: number) => LinearDocsBackend;
    /** The clock of the throttle and the deadlines. */
    now?: () => number;
}

/** What the hook reads from its input; every field is optional, as a broken input must not stop the hook. */
interface HookInput {
    sessionId?: string;
    cwd?: string;
    stopHookActive: boolean;
    /** The file an `Edit` or `Write` changed (`tool_input.file_path`). */
    filePath?: string;
}

type FailureKind = 'signIn' | 'offline' | 'failure';

/** Steps start no new file after these offsets from the hook's start, keeping a run under 40 s of the 60 s timeout. */
const PULL_BUDGET_MS = 20 * 1000;
const PUSH_BUDGET_MS = 32 * 1000;
/** No request or rate-limit wait runs past this offset from the hook's start. */
const RUN_LIMIT_MS = 40 * 1000;
/** The push after one edit runs while the agent waits, so it gets less. */
const POST_TOOL_USE_LIMIT_MS = 20 * 1000;
const STOP_LOCK_WAIT_MS = 15 * 1000;
const SESSION_END_LOCK_WAIT_MS = 5 * 1000;
const PROMPT_INTERVAL_MS = 60 * 1000;
const FULL_PASS_INTERVAL_MS = 15 * 60 * 1000;
/** Session ids remembered per message kind; older ones are forgotten. */
const TOLD_KEPT = 50;
const LOG_LIMIT_BYTES = 1024 * 1024;

/**
 * Runs one Claude Code hook event and returns what the hook prints. Never throws: a sync must never break the session.
 *
 * - session-start: a full pass (pull, then push), skipped while another session syncs.
 * - prompt: at most once a minute an incremental pull (a full pass every 15 minutes), then the push. Only these two
 *   pull, so a file never changes under the agent in the middle of its turn.
 * - post-tool-use: pushes the one file under the documents folder the edit changed, never pulls, and does not wait for
 *   the lock: while another run holds it, the file is left for the stop.
 * - stop: waits up to 15 s for the lock, pushes every changed file, and blocks once for a conflict it created.
 * - session-end: the push.
 *
 * Signing in, an unreachable Linear and failures are told once per session.
 */
export async function runHook(options: RunHookOptions): Promise<string> {
    try {
        return await handleHook(options);
    } catch {
        // What the run cannot report itself (no git, an unwritable state dir): the session goes on.
        return '';
    }
}

async function handleHook(options: RunHookOptions): Promise<string> {
    const { event } = options;
    const input = parseInput(options.input);
    const now = options.now ?? Date.now;
    const started = now();
    const workspace = await resolveWorkspace({
        cwd: options.projectDir ?? input.cwd ?? options.cwd,
        folder: options.folder,
    });
    if (workspace == null) {
        return '';
    }
    let only: string | undefined;
    if (event === 'post-tool-use') {
        only = editedDocument(workspace, input);
        if (only == null) {
            return '';
        }
    }
    if (event === 'prompt' && (await pulledRecently(workspace.store, started))) {
        return '';
    }
    const lock = await takeLock(event, workspace.store.lockPath);
    if (lock == null) {
        return '';
    }
    try {
        return await runLocked({ options, input, workspace, started, now, only });
    } finally {
        await lock.release();
    }
}

interface RunLockedParams {
    options: RunHookOptions;
    input: HookInput;
    workspace: Workspace;
    started: number;
    now: () => number;
    only: string | undefined;
}

async function runLocked({ options, input, workspace, started, now, only }: RunLockedParams): Promise<string> {
    const { event } = options;
    const { store } = workspace;
    const run: SyncRun = {};
    let failure: unknown = null;
    let conflictsBefore = new Set<string>();
    try {
        const state = await store.load();
        conflictsBefore = conflictKeys(state);
        const pulls = event === 'session-start' || event === 'prompt';
        const fullPass =
            event === 'session-start' ||
            state.lastFullPass == null ||
            started - Date.parse(state.lastFullPass) >= FULL_PASS_INTERVAL_MS;
        const limit = started + (event === 'post-tool-use' ? POST_TOOL_USE_LIMIT_MS : RUN_LIMIT_MS);
        const deadlines: SyncDeadlines = {
            pull: pulls ? started + PULL_BUDGET_MS : undefined,
            push: event === 'post-tool-use' ? limit : started + PUSH_BUDGET_MS,
        };
        if (pulls) {
            // Recorded before the run, so a prompt right after a failed pull does not retry at once.
            state.lastPullAt = new Date(started).toISOString();
            await store.save(state);
        }
        await syncOnce({
            backend: options.createBackend(limit),
            workspace,
            mode: fullPass ? 'full' : 'incremental',
            deadlines,
            only,
            run,
            now,
        });
    } catch (error) {
        failure = error;
    }

    const kind = failure == null ? null : classify(failure);
    if (kind === 'failure') {
        await logFailure(store, event, failure);
    }

    switch (event) {
        case 'stop':
            return await stopBlock(workspace, input, options, conflictsBefore);
        case 'session-end':
            return '';
        case 'session-start':
        case 'prompt':
        case 'post-tool-use': {
            const told = kind == null ? '' : await tellOnce({ options, input, store, kind, failure });
            const state = await store.load();
            const report = renderReport({
                run,
                state: event === 'post-tool-use' ? { ...state, files: {} } : state,
                documents: prefix(workspace, options.folder),
                listSent: event !== 'post-tool-use',
                commandHint: options.commandHint,
                userLanguage: options.userLanguage,
            });
            return contextOutput(event, [told, report].filter(paragraph => paragraph !== '').join('\n\n'));
        }
        default:
            return assertNever(event);
    }
}

function contextOutput(event: 'session-start' | 'prompt' | 'post-tool-use', context: string): string {
    if (context === '') {
        return '';
    }
    const hookEventName = {
        'session-start': 'SessionStart',
        prompt: 'UserPromptSubmit',
        'post-tool-use': 'PostToolUse',
    }[event];
    return JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: context } });
}

/** Blocks the Stop once for conflicts this push created; never right after a block (`stop_hook_active`). */
async function stopBlock(
    workspace: Workspace,
    input: HookInput,
    options: RunHookOptions,
    before: Set<string>,
): Promise<string> {
    if (input.stopHookActive) {
        return '';
    }
    const state = await workspace.store.load();
    const created = Object.values(state.files).filter(
        file => file.conflictUpdatedAt != null && !before.has(conflictKey(file.id, file.conflictUpdatedAt)),
    );
    if (created.length === 0) {
        return '';
    }
    const paths = created.map(file => file.path).toSorted();
    const reason = renderStopBlock(paths, prefix(workspace, options.folder), options.userLanguage);
    return JSON.stringify({ decision: 'block', reason });
}

interface TellOnceParams {
    options: RunHookOptions;
    input: HookInput;
    store: StateStore;
    kind: FailureKind;
    failure: unknown;
}

/** The failure's message, unless this session was told of this kind already; recorded in the state. */
async function tellOnce({ options, input, store, kind, failure }: TellOnceParams): Promise<string> {
    try {
        const state = await store.load();
        if (input.sessionId != null) {
            const told = state.toldSessions[kind] ?? [];
            if (told.includes(input.sessionId)) {
                return '';
            }
            state.toldSessions[kind] = [...told, input.sessionId].slice(-TOLD_KEPT);
            await store.save(state);
        }
    } catch {
        // A state that cannot be read or written: tell every time rather than never.
    }
    switch (kind) {
        case 'signIn':
            return renderSignInNeeded(
                failure instanceof Error ? failure.message : 'sign in to Linear',
                options.userLanguage,
            );
        case 'offline':
            return renderOffline();
        case 'failure':
            return renderFailure(logPath(store));
        default:
            return assertNever(kind);
    }
}

/** The edited file, relative to the documents folder, when it is a mirrored Markdown file there. */
function editedDocument(workspace: Workspace, input: HookInput): string | undefined {
    if (input.filePath == null) {
        return undefined;
    }
    const absolute = isAbsolute(input.filePath)
        ? input.filePath
        : resolve(input.cwd ?? workspace.workTree, input.filePath);
    if (!isInside(workspace.documentsDir, absolute) || !absolute.endsWith('.md')) {
        return undefined;
    }
    const path = relative(workspace.documentsDir, absolute);
    return path === INDEX_FILE ? undefined : path;
}

async function takeLock(event: HookEvent, path: string): Promise<LockHandle | null> {
    switch (event) {
        case 'session-start':
        case 'prompt':
        case 'post-tool-use':
            return await tryAcquireLock(path);
        case 'stop':
            return await acquireLock(path, { timeoutMs: STOP_LOCK_WAIT_MS });
        case 'session-end':
            return await acquireLock(path, { timeoutMs: SESSION_END_LOCK_WAIT_MS });
        default:
            return assertNever(event);
    }
}

async function pulledRecently(store: StateStore, now: number): Promise<boolean> {
    try {
        const { lastPullAt } = await store.load();
        return lastPullAt != null && now - Date.parse(lastPullAt) < PROMPT_INTERVAL_MS;
    } catch {
        // A corrupt state is reported by the run itself.
        return false;
    }
}

function parseInput(text: string): HookInput {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        parsed = null;
    }
    if (typeof parsed !== 'object' || parsed === null) {
        return { stopHookActive: false };
    }
    const sessionId: unknown = Reflect.get(parsed, 'session_id');
    const cwd: unknown = Reflect.get(parsed, 'cwd');
    const toolInput: unknown = Reflect.get(parsed, 'tool_input');
    const filePath: unknown =
        typeof toolInput === 'object' && toolInput !== null ? Reflect.get(toolInput, 'file_path') : undefined;
    return {
        sessionId: typeof sessionId === 'string' && sessionId !== '' ? sessionId : undefined,
        cwd: typeof cwd === 'string' && cwd !== '' ? cwd : undefined,
        stopHookActive: Reflect.get(parsed, 'stop_hook_active') === true,
        filePath: typeof filePath === 'string' && filePath !== '' ? filePath : undefined,
    };
}

function classify(error: unknown): FailureKind {
    if (error instanceof LinearSignInRequiredError) {
        return 'signIn';
    }
    if (error instanceof LinearNetworkError || error instanceof LinearRateLimitError) {
        return 'offline';
    }
    return error instanceof LinearApiError && error.status >= 500 ? 'offline' : 'failure';
}

function conflictKeys(state: SyncState): Set<string> {
    return new Set(
        Object.values(state.files).flatMap(file =>
            file.conflictUpdatedAt == null ? [] : [conflictKey(file.id, file.conflictUpdatedAt)],
        ),
    );
}

/** A conflict is new when its file had none, or one against another version in Linear. */
function conflictKey(id: string, updatedAt: string): string {
    return `${id}@${updatedAt}`;
}

/** The documents folder as the agent's session sees it: relative in the main checkout, absolute from a worktree. */
function prefix(workspace: Workspace, folder: string): string {
    return workspace.workTree === workspace.mainDir ? `${folder}/` : `${workspace.documentsDir}/`;
}

function logPath(store: StateStore): string {
    return join(store.dir, 'hook.log');
}

async function logFailure(store: StateStore, event: HookEvent, error: unknown) {
    const text = error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);
    const path = logPath(store);
    const entry = `${new Date().toISOString()} ${event}: ${text}\n`;
    try {
        if ((await stat(path)).size > LOG_LIMIT_BYTES) {
            await writeFile(path, entry);
            return;
        }
    } catch {
        // No log yet.
    }
    await appendFile(path, entry);
}
