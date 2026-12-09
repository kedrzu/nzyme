import type { SlackMessageRecord } from './formatSlackMessages.js';
import { pollSlackUntil } from './pollSlackUntil.js';
import type { SlackReadClient } from './readSlackConversation.js';
import { toSlackMessageRecord } from './readSlackConversation.js';
import { selectReplies } from './selectReplies.js';
import { withDefinedTs } from './withDefinedTs.js';

/** Default poll interval for `wait` and `send --wait`, overridable with `--poll`. */
export const DEFAULT_POLL_INTERVAL_SECONDS = 60;

/** Default deadline for `wait` and `send --wait`, overridable with `--timeout`. */
export const DEFAULT_TIMEOUT_SECONDS = 8 * 60 * 60;

export interface WatchSlackThreadParams {
    /** Called once per poll: the wait outlives the user token (refreshed only once it nears expiry,
     *  hours before the default 8h deadline), so no client may be held across the whole wait. */
    getClient: () => Promise<SlackReadClient>;
    channelId: string;
    /** ts anchoring `conversations.replies` — the thread's root message. */
    threadTs: string;
    /** A message counts as a reply only once its ts compares strictly after this one. */
    baselineTs: string;
    /** Slack user id of the token owner, from `auth.test`: the agent's own messages are never a reply. */
    ownerId: string;
    pollIntervalMs: number;
    /** Wall-clock instant (`Date.now()` milliseconds) the wait gives up at — see {@link pollSlackUntil}. */
    deadline: number;
}

export type WatchSlackThreadResult = { outcome: 'replied'; message: SlackMessageRecord } | { outcome: 'timed_out' };

/**
 * Parses a `--poll`/`--timeout` value (seconds) into milliseconds, or returns `undefined` for
 * anything that isn't a positive number — shared by `wait` and `send --wait` so both reject a bad
 * value the same way.
 * @__NO_SIDE_EFFECTS__
 */
export function parseWaitSecondsToMs(value: string): number | undefined {
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

/**
 * Polls a thread for the first reply posted after `baselineTs` (`selectReplies`: anything but the
 * agent's own messages) — what `wait` and `send --wait` both block on, through {@link pollSlackUntil}.
 */
export async function watchSlackThread(params: WatchSlackThreadParams): Promise<WatchSlackThreadResult> {
    const { pollIntervalMs, deadline } = params;

    const reply = await pollSlackUntil({ attempt: () => pollForReply(params), pollIntervalMs, deadline });
    return reply ? { outcome: 'replied', message: reply } : { outcome: 'timed_out' };
}

type PollForReplyParams = Pick<
    WatchSlackThreadParams,
    'getClient' | 'channelId' | 'threadTs' | 'baselineTs' | 'ownerId'
>;

/** One poll, on a client carrying a token fresh for this poll. Returns the earliest reply found, or
 *  `undefined` for "nothing yet". */
async function pollForReply(params: PollForReplyParams): Promise<SlackMessageRecord | undefined> {
    const { getClient, channelId, threadTs, baselineTs, ownerId } = params;

    const client = await getClient();
    const response = await client.conversations.replies({ channel: channelId, ts: threadTs, oldest: baselineTs });

    // `oldest` already asks Slack to exclude the baseline itself, but the comparison is redone
    // locally with `selectReplies` rather than trusted blindly — the one place that decides
    // "is this a reply" stays the numerically-correct, unit-tested one.
    const reply = selectReplies({ messages: withDefinedTs(response.messages ?? []), baselineTs, ownerId })[0];
    return reply && (await toSlackMessageRecord(client, channelId, reply));
}
