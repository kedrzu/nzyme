/** The chats a WhatsApp source reads when it reads only some: groups by name, one-to-one chats by WhatsApp ID. */
export interface WhatsAppChats {
    groups: string[];
    people: { name: string; jid: string }[];
}

/** One message as the WhatsApp reader prints it with `--json`. */
export interface WhatsAppMessage {
    /** The message's WhatsApp id. */
    id: string;
    /** Unix time in seconds. */
    time: number;
    /** The chat's name: a group's name, or a contact's for a one-to-one chat; `null` when the app has none. */
    chat: string | null;
    jid: string;
    /** `me` for the person's own messages. */
    sender: string;
    text: string;
}

/**
 * Reads one chat's messages from `since` on (all of them when `null`), the chat named as the list names it: a group
 * by its name, a person by their WhatsApp ID. `null` when no chat, or more than one, matches.
 */
export type WhatsAppReader = (chat: string, since: Date | null) => Promise<WhatsAppMessage[] | null>;

/** Reads every chat's messages from `since` on (all of them when `null`). */
export type WhatsAppAllChatsReader = (since: Date | null) => Promise<WhatsAppMessage[]>;
