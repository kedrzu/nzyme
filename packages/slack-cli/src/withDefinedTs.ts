import type { SlackConversationMessage } from './readSlackConversation.js';

/**
 * Drops the messages without a `ts`. `SlackConversationMessage.ts` is optional in the wire type; a
 * message truly missing one cannot be ordered, so it is dropped rather than defaulted.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function withDefinedTs(messages: SlackConversationMessage[]): (SlackConversationMessage & { ts: string })[] {
    return messages.filter((message): message is SlackConversationMessage & { ts: string } => message.ts != null);
}
