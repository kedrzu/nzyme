import { compareSlackTimestamps } from '@nzyme/slack/utils/compareSlackTimestamps.js';

/** The minimal shape `selectOwnMessageBaseline` needs from a Slack message — its timestamp, and the
 *  raw `text` field checked for the signature line. */
export interface SlackTimestampedMessage {
    ts: string;
    text: string | undefined;
}

/**
 * Selects every message posted strictly after `baselineTs` — what `wait` treats as a reply.
 * Deliberately ignores who posted it (needs only a `ts`): the agent and the developer post with the
 * same Slack account — the developer's own user token — so "posted by someone else"
 * cannot distinguish a reply from the agent's own message, and a reply is anything new in the
 * thread — including one the developer typed himself to steer the conversation. Compares with
 * `compareSlackTimestamps`, never as strings.
 * @__NO_SIDE_EFFECTS__
 */
export function selectMessagesAfter<T extends { ts: string }>(messages: T[], baselineTs: string): T[] {
    return messages.filter(message => compareSlackTimestamps(message.ts, baselineTs) > 0);
}

/** Arguments of {@link selectOwnMessageBaseline}. */
export interface SelectOwnMessageBaselineParams<T extends SlackTimestampedMessage> {
    /** Every message of the thread. */
    messages: T[];
    threadRootTs: string;
    /** The product's signature line, which `buildSlackMessage` puts at the start of the text it posts. */
    signature: string;
}

/**
 * Picks the baseline for a re-armed standalone `wait` that was not given `--after`: the last message
 * in the thread that our own tool posted, never the thread's opening message. This is what makes a
 * re-arm correct — if the agent had posted a follow-up after asking, baselining on the opening
 * message would make that follow-up look like the reply.
 *
 * "Posted by our own tool" is judged by the signature line every signed `buildSlackMessage` puts at the
 * start of the top-level `text` field, NOT by the Slack author id — the agent and the developer share one
 * Slack account (`DECISIONS.md#d10`), so a reply the developer types directly in Slack's own UI carries
 * the exact same author id as a message this tool posted, and would wrongly look like our own follow-up
 * if author id were the test. The signature is the only thing that actually says "the tool wrote this".
 * Falls back to `threadRootTs` only when the tool never posted into this thread at all.
 * @__NO_SIDE_EFFECTS__
 */
export function selectOwnMessageBaseline<T extends SlackTimestampedMessage>(
    params: SelectOwnMessageBaselineParams<T>,
): string {
    const { messages, threadRootTs, signature } = params;

    let latest: string | undefined;
    for (const message of messages) {
        if (!startsWithSignature(message.text, signature)) {
            continue;
        }
        if (!latest || compareSlackTimestamps(message.ts, latest) > 0) {
            latest = message.ts;
        }
    }
    return latest ?? threadRootTs;
}

/**
 * Whether the text's first line is the signature line, as `buildSlackMessage` puts it there. Verified
 * live against `conversations.replies` (2026-09-21): Slack echoes a leading emoji back as its shortcode
 * (`🤖` as `:robot_face:`), so a shortcode in place of the line's leading emoji is accepted. Only the
 * whole first line counts, so a person writing the same words mid-text is not taken for the agent.
 */
function startsWithSignature(text: string | undefined, signature: string): boolean {
    const firstLine = text?.split('\n', 1)[0];
    if (firstLine == null) {
        return false;
    }
    if (firstLine === signature) {
        return true;
    }
    const emoji = /^\p{Extended_Pictographic}\S*/u.exec(signature);
    const shortcode = /^:[\w+-]+:/.exec(firstLine);
    return (
        emoji != null && shortcode != null && firstLine.slice(shortcode[0].length) === signature.slice(emoji[0].length)
    );
}
