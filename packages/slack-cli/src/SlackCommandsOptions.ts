import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { SlackAuthShape } from './defineSlackAuth.js';

/** The task the work belongs to, linked from the footer of the message that opens a thread. */
export interface SlackTaskLink {
    /** The bare task id, the link's text. */
    id: string;
    url: string;
}

/** Options of {@link defineSlackCommands}. */
export interface SlackCommandsOptions {
    /** The command path prefix, space-separated. Default `slack`. */
    prefix?: string;
    /**
     * The product's unit from `defineSlackAuth`, defined once and shared with any other code that needs
     * the developer's token.
     */
    auth: Injectable<SlackAuthShape>;
    /**
     * Resolves the task the current work belongs to, or `undefined` when there is none; `send` and
     * `edit` link it from the footer of a thread's opening message. Unset, no footer links a task.
     */
    taskLink?: () => Promise<SlackTaskLink | undefined>;
    /**
     * Returns the line `send` and `edit` put at the start of a message's text and in its footer, or
     * `undefined` to leave the message unsigned. The product owns the wording; `ResolveAgentCommand`
     * (`@nzyme/cli-core`) names the agent and model to build it from. `wait` without `--after` finds the
     * agent's own last message by this line leading its text; unset, or returning `undefined`, nothing
     * is signed and `wait` baselines on the message its permalink names.
     */
    signature?: () => Promise<string | undefined>;
}

/** What every Slack command is defined with. */
export interface SlackCommandParams {
    /** The command path prefix, space-separated (`slack`). */
    prefix: string;
    auth: Injectable<SlackAuthShape>;
    taskLink?: () => Promise<SlackTaskLink | undefined>;
    signature?: () => Promise<string | undefined>;
}
