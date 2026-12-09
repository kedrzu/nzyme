import { compareSlackTimestamps } from '@nzyme/slack/utils/compareSlackTimestamps.js';

import type { SlackMessageAuthorship } from './isAgentSlackMessage.js';
import { isAgentSlackMessage } from './isAgentSlackMessage.js';

/** The minimal shape `selectReplies` and `selectOwnMessageBaseline` need from a Slack message — its
 *  timestamp and its authorship. */
export interface SlackTimestampedMessage extends SlackMessageAuthorship {
    ts: string;
}

/** Arguments of {@link selectReplies}. */
export interface SelectRepliesParams<T extends SlackTimestampedMessage> {
    messages: T[];
    /** A message counts only once its ts compares strictly after this one. */
    baselineTs: string;
    /** Slack user id of the token owner, from `auth.test`. */
    ownerId: string;
}

/**
 * Selects what `wait` treats as a reply: every message posted strictly after `baselineTs` that the
 * agent did not post itself ({@link isAgentSlackMessage}). A message the developer types by hand in
 * Slack is a reply even though it carries the same author id as the agent's — that is how he steers
 * a conversation his agent is having — while a follow-up the agent posts into the thread during the
 * wait never is, whatever its text. Compares with `compareSlackTimestamps`, never as strings.
 * @__NO_SIDE_EFFECTS__
 */
export function selectReplies<T extends SlackTimestampedMessage>(params: SelectRepliesParams<T>): T[] {
    const { messages, baselineTs, ownerId } = params;
    return messages.filter(
        message => compareSlackTimestamps(message.ts, baselineTs) > 0 && !isAgentSlackMessage(message, ownerId),
    );
}

/** Arguments of {@link selectOwnMessageBaseline}. */
export interface SelectOwnMessageBaselineParams<T extends SlackTimestampedMessage> {
    /** Every message of the thread. */
    messages: T[];
    threadRootTs: string;
    /** Slack user id of the token owner, from `auth.test`. */
    ownerId: string;
}

/**
 * Picks the baseline for a re-armed standalone `wait` that was not given `--after`: the last message
 * in the thread the agent posted itself ({@link isAgentSlackMessage}), never the thread's opening
 * message. This is what makes a re-arm correct — if the agent had posted a follow-up after asking,
 * baselining on the opening message would make that follow-up look like the reply. Recognised by
 * authorship, not by text, so neither a missing signature nor a different model name in it can make
 * the agent's own message look like somebody else's. Falls back to `threadRootTs` only when the agent
 * never posted into this thread at all.
 * @__NO_SIDE_EFFECTS__
 */
export function selectOwnMessageBaseline<T extends SlackTimestampedMessage>(
    params: SelectOwnMessageBaselineParams<T>,
): string {
    const { messages, threadRootTs, ownerId } = params;

    let latest: string | undefined;
    for (const message of messages) {
        if (!isAgentSlackMessage(message, ownerId)) {
            continue;
        }
        if (!latest || compareSlackTimestamps(message.ts, latest) > 0) {
            latest = message.ts;
        }
    }
    return latest ?? threadRootTs;
}
