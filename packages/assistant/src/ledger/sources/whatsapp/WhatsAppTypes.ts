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
