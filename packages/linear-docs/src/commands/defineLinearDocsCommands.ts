import { mkdir } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import type { Container } from '@nzyme/ioc/Container.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import type { LinearAuthShape } from '@nzyme/linear/auth/defineLinearAuth.js';
import { LinearSignInRequiredError } from '@nzyme/linear/auth/LinearSignInRequiredError.js';

import { CLAUDE_PROJECT_DIR } from '../env.js';
import { createGraphqlBackend } from '../backend/createGraphqlBackend.js';
import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { HOOK_EVENTS, runHook } from '../hook/hook.js';
import { postProjectComment } from '../projects/postProjectComment.js';
import { PROJECT_HEALTHS, PROJECT_UPDATE_STATUSES, postProjectUpdate } from '../projects/postProjectUpdate.js';
import type { HookEvent } from '../hook/hook.js';
import { renderReport } from '../hook/messages.js';
import { LinearDocsBusyError, takeSyncLock } from '../sync/pushDocument.js';
import { DOCUMENTS_FOLDER, resolveWorkspace } from '../sync/resolveWorkspace.js';
import type { Workspace } from '../sync/resolveWorkspace.js';
import { syncOnce } from '../sync/syncOnce.js';
import type { SyncRun, SyncSteps } from '../sync/syncOnce.js';

/** Options of {@link defineLinearDocsCommands}. */
export interface LinearDocsCommandsOptions {
    /** The product's Linear sign-in (`defineLinearAuth`); it needs the `write` scope. */
    auth: Injectable<LinearAuthShape>;
    /** How the agent runs these commands, e.g. `bun docs`; `docs` by default. */
    commandHint?: string;
    /** The backend; the GraphQL one over `auth` by default. For tests. */
    createBackend?: (container: Container, deadline: number | undefined) => LinearDocsBackend;
}

/** The commands' group: `docs pull`, `docs sync`, `docs hook`, `docs comment`, `docs update`. */
const GROUP = 'docs';
/** How long the commands wait for a hook of another session to finish its run. */
const LOCK_WAIT_MS = 60 * 1000;

/**
 * Defines the Linear documents sync commands for a product CLI, which spreads them into `execute({ commands })`:
 * `pull`, `sync` (the pull, then the push), `hook <event>` for Claude Code hooks, and `comment` and `update`, which
 * add new text to a project: an entry of its log, or a project update from its lead. The documents
 * live in the repo's main checkout and the state in its common git directory, so every worktree shares one sync.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLinearDocsCommands(options: LinearDocsCommandsOptions): CommandClass[] {
    const commandHint = options.commandHint ?? GROUP;
    const createBackend =
        options.createBackend ??
        ((container: Container, deadline: number | undefined) => {
            const auth = container.resolve(options.auth);
            return createGraphqlBackend({ authorization: async () => `Bearer ${await auth.get()}`, deadline });
        });

    class LinearDocsPullCommand extends Command {
        static override paths = [[GROUP, 'pull']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Download every Linear document and project the user can see into the documents folder',
        });

        override async run() {
            const run = await syncNow(this.container, { pull: 'full' });
            this.context.stdout.write(`${run}\n`);
        }
    }

    class LinearDocsSyncCommand extends Command {
        static override paths = [[GROUP, 'sync']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Pull from Linear, then send local edits',
        });

        override async run() {
            const run = await syncNow(this.container, { pull: 'full', pushDeadline: Number.POSITIVE_INFINITY });
            this.context.stdout.write(`${run}\n`);
        }
    }

    class LinearDocsHookCommand extends Command {
        static override paths = [[GROUP, 'hook']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Run the sync for a Claude Code hook event',
            details: `
                Reads the hook's JSON from stdin and prints the hook's output. Always exits 0: a sync
                problem never breaks the session.
            `,
            examples: [['At session start', `${GROUP} hook session-start`]],
        });

        event = Option.String({ required: true });

        override async run() {
            try {
                if (!isHookEvent(this.event)) {
                    return 0;
                }
                const container = this.container;
                const output = await runHook({
                    event: this.event,
                    input: await readStdin(this.context.stdin),
                    projectDir: container.resolve(CLAUDE_PROJECT_DIR) || undefined,
                    cwd: process.cwd(),
                    commandHint,
                    createBackend: deadline => createBackend(container, deadline),
                });
                if (output !== '') {
                    this.context.stdout.write(`${output}\n`);
                }
            } catch {
                // `runHook` never throws; this covers reading stdin.
            }
            return 0;
        }
    }

    class LinearDocsCommentCommand extends Command {
        static override paths = [[GROUP, 'comment']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Add a comment on a project: an entry of its log, in its comments.md after the next pull',
            details: `
                The project is named by its folder under documents/projects/, its id or its Linear URL. The
                text (Markdown) is the last argument, or stdin when it is left out.
            `,
            examples: [['Log a finding', `echo 'The contract is signed.' | ${GROUP} comment website-relaunch`]],
        });

        project = Option.String({ required: true });
        text = Option.String({ required: false });

        override async run() {
            const body = this.text ?? (await readPipedText(this.context.stdin));
            const state = await (await openWorkspace()).store.load();
            const { project, comment } = await signedIn(() =>
                postProjectComment({
                    backend: createBackend(this.container, undefined),
                    state,
                    project: this.project,
                    text: body,
                }),
            );
            this.context.stdout.write(`Commented on ${project.name}: ${comment.url}\n`);
        }
    }

    class LinearDocsUpdateCommand extends Command {
        static override paths = [[GROUP, 'update']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Post a project update with its health, and optionally move the project to a status',
            details: `
                Only for the project's lead, and never on a project labelled Perpetual: anything else is refused
                before Linear is written to. The project is named by its folder under documents/projects/, its
                id or its Linear URL. The text (Markdown) is the last argument, or stdin when it is left out.
            `,
            examples: [
                ['Report a risk', `${GROUP} update website-relaunch --health atRisk 'The vendor is late.'`],
                ['Close a project', `${GROUP} update website-relaunch --health onTrack --status completed 'Shipped.'`],
            ],
        });

        project = Option.String({ required: true });
        text = Option.String({ required: false });
        health = Option.String('--health', { required: true, description: PROJECT_HEALTHS.join(', ') });
        status = Option.String('--status', { description: PROJECT_UPDATE_STATUSES.join(', ') });

        override async run() {
            const health = PROJECT_HEALTHS.find(candidate => candidate === this.health);
            if (health == null) {
                throw new UsageError(`--health is one of ${PROJECT_HEALTHS.join(', ')}.`);
            }
            const status = PROJECT_UPDATE_STATUSES.find(candidate => candidate === this.status);
            if (this.status != null && status == null) {
                throw new UsageError(`--status is one of ${PROJECT_UPDATE_STATUSES.join(', ')}.`);
            }
            const body = this.text ?? (await readPipedText(this.context.stdin));
            const state = await (await openWorkspace()).store.load();
            const posted = await signedIn(() =>
                postProjectUpdate({
                    backend: createBackend(this.container, undefined),
                    state,
                    project: this.project,
                    text: body,
                    health,
                    status,
                }),
            );
            const moved = posted.status == null ? '' : `, and moved it to ${posted.status.name}`;
            this.context.stdout.write(`Posted an update on ${posted.project.name}${moved}: ${posted.update.url}\n`);
        }
    }

    return [
        LinearDocsPullCommand,
        LinearDocsSyncCommand,
        LinearDocsHookCommand,
        LinearDocsCommentCommand,
        LinearDocsUpdateCommand,
    ];

    /** Runs the steps under the lock, waiting for another session's hook, and returns the report for the user. */
    async function syncNow(container: Container, steps: SyncSteps): Promise<string> {
        const workspace = await openWorkspace();
        // Asked for explicitly, so a missing folder is downloaded anew.
        await mkdir(workspace.documentsDir, { recursive: true });
        const lock = await takeSyncLock(workspace, LOCK_WAIT_MS).catch((error: unknown) => {
            throw error instanceof LinearDocsBusyError ? new UsageError(error.message) : error;
        });
        const run: SyncRun = {};
        try {
            await signedIn(() =>
                syncOnce({
                    backend: createBackend(container, undefined),
                    workspace,
                    steps,
                    run,
                }),
            );
        } finally {
            await lock.release();
        }
        const report = renderReport({
            run,
            documents: `${DOCUMENTS_FOLDER}/`,
            listSent: true,
            commandHint,
        });
        return report || 'Linear sync: everything is up to date.';
    }

    async function openWorkspace(): Promise<Workspace> {
        const workspace = await resolveWorkspace({ cwd: process.cwd() });
        if (workspace == null) {
            throw new UsageError('Run this inside the git repository the documents belong to.');
        }
        return workspace;
    }
}

function isHookEvent(value: string): value is HookEvent {
    return HOOK_EVENTS.some(event => event === value);
}

/** Runs `work`, telling a missing sign-in as a usage error: the message names the command that signs in. */
async function signedIn<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work();
    } catch (error) {
        if (error instanceof LinearSignInRequiredError) {
            throw new UsageError(error.message);
        }
        throw error;
    }
}

/** The text of a comment or an update from stdin; a terminal has none to give, and waiting for it would hang. */
async function readPipedText(stdin: Readable): Promise<string> {
    if (isTerminal(stdin)) {
        throw new UsageError('Pass the text as the last argument, or pipe it on stdin.');
    }
    return await text(stdin);
}

/** A terminal gives no hook input; waiting for one would hang. */
async function readStdin(stdin: Readable): Promise<string> {
    return isTerminal(stdin) ? '' : await text(stdin);
}

function isTerminal(stdin: Readable): boolean {
    return 'isTTY' in stdin && stdin.isTTY === true;
}
