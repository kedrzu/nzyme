import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerDb } from '../../openLedgerDatabase.js';
import { findNewestSourceTime } from '../../store/findNewestSourceTime.js';
import { insertLedgerItems } from '../../store/insertLedgerItems.js';
import { firstLine } from '../../utils/firstLine.js';
import { shortenTitle } from '../../utils/shortenTitle.js';
import type { WhatsAppAllChatsReader } from './WhatsAppTypes.js';

/** Options of {@link syncAllWhatsAppChats}. */
export interface AllWhatsAppChatsSyncOptions {
    /** The source's name: its items' `source`. */
    source: string;
    now: Date;
}

/** What a sync of every chat brought in. */
export interface AllWhatsAppChatsSyncResult {
    /** The chats the messages read came from. */
    chats: number;
    added: number;
}

/**
 * Brings the messages of every chat into the ledger, chats never seen before included, each message placed at its
 * chat. One read of every chat from the newest stored message of any of them: the minute it shares with what is stored
 * comes again and is dropped by its id. A message the app receives late, with an older time, is missed.
 */
export async function syncAllWhatsAppChats(
    read: WhatsAppAllChatsReader,
    db: LedgerDb,
    options: AllWhatsAppChatsSyncOptions,
): Promise<AllWhatsAppChatsSyncResult> {
    const messages = await read(findNewestSourceTime(db, options.source));
    const items = messages.map((message): NewLedgerItem => ({
        source: options.source,
        sourceId: `${message.jid}/${message.id}`,
        place: message.jid,
        placeName: message.chat ?? message.jid,
        author: message.sender,
        title: shortenTitle(firstLine(message.text) || '(no text)'),
        link: null,
        happenedAt: new Date(Math.round(message.time * 1000)),
        syncedAt: options.now,
    }));
    return {
        chats: new Set(messages.map(message => message.jid)).size,
        added: insertLedgerItems(db, items),
    };
}
