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
import type { HookEvent } from '../hook/hook.js';
import { renderReport } from '../hook/messages.js';
import { acquireLock } from '../state/lock.js';
import { resolveWorkspace } from '../sync/resolveWorkspace.js';
import type { Workspace } from '../sync/resolveWorkspace.js';
import { syncOnce } from '../sync/syncOnce.js';
import type { SyncDeadlines, SyncRun } from '../sync/syncOnce.js';

/** Options of {@link defineLinearDocsCommands}. */
export interface LinearDocsCommandsOptions {
    /** The product's Linear sign-in (`defineLinearAuth`); it needs the `write` scope. */
    auth: Injectable<LinearAuthShape>;
    /** Command prefix; `docs` (the default) gives `docs pull`. */
    prefix?: string;
    /** The documents folder, relative to the repo's main checkout; `documents` by default. */
    folder?: string;
    /** How the agent runs these commands, e.g. `bun docs`; the prefix by default. */
    commandHint?: string;
    /** The language the agent speaks to the user, e.g. `Spanish`; unset, the user's own language. */
    userLanguage?: string;
    /** The backend; the GraphQL one over `auth` by default. For tests. */
    createBackend?: (container: Container, deadline: number | undefined) => LinearDocsBackend;
}

/** How long the commands wait for a hook of another session to finish its run. */
const LOCK_WAIT_MS = 60 * 1000;

/**
 * Defines the Linear documents sync commands for a product CLI, which spreads them into `execute({ commands })`:
 * `pull` (a full pull), `sync` (a full pull, then the push) and `hook <event>` for Claude Code hooks. The documents
 * live in the repo's main checkout and the state in its common git directory, so every worktree shares one sync.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLinearDocsCommands(options: LinearDocsCommandsOptions): CommandClass[] {
    const prefix = options.prefix ?? 'docs';
    const folder = options.folder ?? 'documents';
    const commandHint = options.commandHint ?? prefix;
    const createBackend =
        options.createBackend ??
        ((container: Container, deadline: number | undefined) => {
            const auth = container.resolve(options.auth);
            return createGraphqlBackend({ authorization: async () => `Bearer ${await auth.get()}`, deadline });
        });

    class LinearDocsPullCommand extends Command {
        static override paths = [[prefix, 'pull']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Download every Linear document and project the user can see into the documents folder',
        });

        override async run() {
            const run = await syncNow(this.container, { pull: Number.POSITIVE_INFINITY });
            this.context.stdout.write(`${run}\n`);
        }
    }

    class LinearDocsSyncCommand extends Command {
        static override paths = [[prefix, 'sync']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Pull from Linear, then send local edits',
        });

        override async run() {
            const run = await syncNow(this.container, {
                pull: Number.POSITIVE_INFINITY,
                push: Number.POSITIVE_INFINITY,
            });
            this.context.stdout.write(`${run}\n`);
        }
    }

    class LinearDocsHookCommand extends Command {
        static override paths = [[prefix, 'hook']];
        static override usage = Command.Usage({
            category: 'Linear documents',
            description: 'Run the sync for a Claude Code hook event',
            details: `
                Reads the hook's JSON from stdin and prints the hook's output. Always exits 0: a sync
                problem never breaks the session.
            `,
            examples: [['At session start', `${prefix} hook session-start`]],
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
                    folder,
                    commandHint,
                    userLanguage: options.userLanguage,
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

    return [LinearDocsPullCommand, LinearDocsSyncCommand, LinearDocsHookCommand];

    /** Runs the steps under the lock, waiting for another session's hook, and returns the report for the user. */
    async function syncNow(container: Container, deadlines: SyncDeadlines): Promise<string> {
        const workspace = await openWorkspace();
        // Asked for explicitly, so a missing folder is downloaded anew.
        await mkdir(workspace.documentsDir, { recursive: true });
        const lock = await acquireLock(workspace.store.lockPath, { timeoutMs: LOCK_WAIT_MS });
        if (lock == null) {
            throw new UsageError('Another Linear documents sync is still running; try again in a minute.');
        }
        const run: SyncRun = {};
        try {
            await syncOnce({
                backend: createBackend(container, undefined),
                workspace,
                mode: 'full',
                deadlines,
                run,
            });
        } catch (error) {
            if (error instanceof LinearSignInRequiredError) {
                throw new UsageError(error.message);
            }
            throw error;
        } finally {
            await lock.release();
        }
        const report = renderReport({
            run,
            state: await workspace.store.load(),
            documents: `${folder}/`,
            listSent: true,
            commandHint,
            userLanguage: options.userLanguage,
        });
        return report || 'Linear sync: everything is up to date.';
    }

    async function openWorkspace(): Promise<Workspace> {
        const workspace = await resolveWorkspace({ cwd: process.cwd(), folder });
        if (workspace == null) {
            throw new UsageError('Run this inside the git repository the documents belong to.');
        }
        return workspace;
    }
}

function isHookEvent(value: string): value is HookEvent {
    return HOOK_EVENTS.some(event => event === value);
}

/** A terminal gives no hook input; waiting for one would hang. */
async function readStdin(stdin: Readable): Promise<string> {
    return 'isTTY' in stdin && stdin.isTTY === true ? '' : await text(stdin);
}
