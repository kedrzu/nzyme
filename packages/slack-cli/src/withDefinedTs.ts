import type { SlackConversationMessage } from './readSlackConversation.js';

/** A conversation message known to carry a `ts` (optional in the Slack wire type). */
export interface SlackConversationMessageWithTs extends SlackConversationMessage {
    ts: string;
}

/**
 * Drops the messages without a `ts`. `SlackConversationMessage.ts` is optional in the wire type; a
 * message truly missing one cannot be ordered, so it is dropped rather than defaulted.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function withDefinedTs(messages: SlackConversationMessage[]): SlackConversationMessageWithTs[] {
    return messages.filter((message): message is SlackConversationMessageWithTs => message.ts != null);
}
