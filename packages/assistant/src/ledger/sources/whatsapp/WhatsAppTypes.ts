import type { WhatsAppChat } from '@nzyme/whatsapp-cli/WhatsAppTypes.js';

/** The chats a WhatsApp source reads when it reads only some: groups by name, one-to-one chats by WhatsApp ID. */
export interface WhatsAppChats {
    groups: string[];
    people: { name: string; jid: string }[];
}

/**
 * Names the chats a WhatsApp source leaves out:
 * - a string containing `@`: the chat with exactly that WhatsApp ID;
 * - any other string: every chat, of any kind, whose name equals it, case and diacritics ignored;
 * - a `RegExp`: every chat whose name it matches (a chat with no name never matches);
 * - a function: every chat it returns `true` for.
 */
export type WhatsAppChatMatcher = string | RegExp | ((chat: WhatsAppChat) => boolean);
