/** What a chat is: a one-to-one chat (`dm`), a group, a broadcast list, the status feed or a community. */
export type WhatsAppChatKind = 'dm' | 'group' | 'broadcast' | 'status' | 'community';

/** One chat of the desktop app. */
export interface WhatsAppChat {
    /** The chat's row id in the app's database; stable while the chat exists on this Mac. */
    id: number;
    /** The group's name or the contact's; `null` when the app has none. */
    name: string | null;
    /** The WhatsApp ID: `<phone>@s.whatsapp.net` for a person, `…@g.us` for a group. */
    jid: string;
    /** `null` for a session type the app added after this package was written. */
    kind: WhatsAppChatKind | null;
    /** `null` when the chat has no message. */
    lastMessageTime: Date | null;
    messageCount: number;
}

/**
 * The answer to a chat query. Not finding a chat is a result, not an error: a query naming a chat that is gone, or
 * matching several, is the caller's to handle (ask which one, skip it), never a failure of the reader.
 */
export type WhatsAppChatLookup =
    | { status: 'found'; chat: WhatsAppChat }
    | { status: 'notFound' }
    | {
          status: 'ambiguous';
          /** Every matching chat, most recent first. */
          candidates: WhatsAppChat[];
      };

/** The kinds of attachment `readMedia` filters by. */
export type WhatsAppMediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker';

/**
 * What a message is. `file` is an attachment of a type this package does not name (a GIF, say); `other` a message
 * type it does not know, with no file.
 */
export type WhatsAppMessageKind =
    | 'text'
    | WhatsAppMediaKind
    | 'contact'
    | 'location'
    | 'system'
    | 'deleted'
    | 'file'
    | 'other';

/** The file of an attachment. */
export interface WhatsAppFile {
    /** The absolute path of the downloaded file; `null` when the app never fetched it on this Mac. */
    path: string | null;
    /** In bytes, as WhatsApp reports it; 0 when unknown. */
    size: number;
    /** A document's original name, else the downloaded file's; `null` when there is neither. */
    name: string | null;
}

/** One message. */
export interface WhatsAppMessage {
    /** The message's WhatsApp id (its stanza id), else its row id in the app's database. */
    id: string;
    time: Date;
    /** The chat's name: a group's name, or a contact's for a one-to-one chat; `null` when the app has none. */
    chat: string | null;
    /** The chat's WhatsApp ID. */
    jid: string;
    fromMe: boolean;
    /** `me` for the person's own messages; the contact's or the group member's name otherwise. */
    sender: string;
    kind: WhatsAppMessageKind;
    /**
     * The message as one line of text: the text itself, or a bracketed description of anything else with the
     * caption after it — `[image /path/to/file.jpg] caption`, `[document Invoice.pdf not downloaded]`,
     * `[location 52.22970,21.01220]`, `[deleted]`.
     */
    text: string;
    /** The attachment, for an image, video, audio, document, sticker or other file; `null` for anything else. */
    file: WhatsAppFile | null;
}
