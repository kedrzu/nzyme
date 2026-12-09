import type { ContextBlock } from '@slack/web-api';

import { slackLink } from '@nzyme/slack/components/slackLink.js';

import type { SlackTaskLink } from './SlackCommandsOptions.js';

export interface BuildSlackFooterParams {
    /** The product's signature line (the `signature` option) — what tells a colleague reading the thread that
     *  an agent, not the developer whose account posted it, wrote this. None when the message is not
     *  signed. */
    signature: string | undefined;
    /** True for a reply into a thread that already opened with the full footer — the short form
     *  repeats only the signature, since the opening message already said where to reply and named the
     *  task. */
    isReply: boolean;
    /** The branch's Linear task, when one exists. Rendered only on the opening message. */
    taskLink: SlackTaskLink | undefined;
}

/**
 * Builds the small grey `context` block a `send` message ends with: the agent's signature when the
 * message is signed, and — on an opening message only — the reply instruction and the task link.
 * `undefined` for an unsigned reply, which has nothing to say in a footer — Slack refuses an empty
 * `context` block. `@nzyme/slack` has no context-block component of its own, so this is the one block
 * built by hand rather than composed from the library.
 */
export function buildSlackFooter(params: BuildSlackFooterParams): ContextBlock | undefined {
    const { signature, isReply, taskLink } = params;

    const segments = signature ? [signature] : [];
    if (!isReply) {
        segments.push('Reply in this thread, that is the only place the agent reads.');
        if (taskLink) {
            segments.push(slackLink(taskLink.url, taskLink.id));
        }
    }

    if (segments.length === 0) {
        return undefined;
    }

    return {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: segments.join(' · ') }],
    };
}
