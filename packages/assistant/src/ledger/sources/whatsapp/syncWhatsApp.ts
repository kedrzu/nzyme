import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerDb } from '../../openLedgerDatabase.js';
import { findNewestItemTime } from '../../store/findNewestItemTime.js';
import { findPlaceByName } from '../../store/findPlaceByName.js';
import { insertLedgerItems } from '../../store/insertLedgerItems.js';
import { firstLine } from '../../utils/firstLine.js';
import { shortenTitle } from '../../utils/shortenTitle.js';
import type { WhatsAppChats, WhatsAppMessage, WhatsAppReader } from './WhatsAppTypes.js';

/** Options of {@link syncWhatsApp}. */
export interface WhatsAppSyncOptions {
    /** The source's name: its items' `source`. */
    source: string;
    chats: WhatsAppChats;
    now: Date;
}

/** What a WhatsApp sync brought in. */
export interface WhatsAppSyncResult {
    chats: number;
    added: number;
    /** Listed chats that could not be read, each with why. */
    missing: string[];
}

/**
 * Brings the messages of the listed chats into the ledger, and of no other chat: a chat is read only when the list
 * names it, never searched for across chats, and a chat the reader answers with that is not the one listed is
 * dropped. Each chat goes on from its newest stored message; a listed chat not found is reported, and the
 * others still read.
 */
export async function syncWhatsApp(
    read: WhatsAppReader,
    db: LedgerDb,
    options: WhatsAppSyncOptions,
): Promise<WhatsAppSyncResult> {
    const result: WhatsAppSyncResult = { chats: 0, added: 0, missing: [] };
    const listed = [
        ...options.chats.groups.map(name => ({
            query: name,
            name,
            isListed: (message: WhatsAppMessage) => fold(message.chat ?? '') === fold(name),
            place: findPlaceByName(db, options.source, name),
        })),
        ...options.chats.people.map(person => ({
            query: person.jid,
            name: person.name,
            isListed: (message: WhatsAppMessage) => message.jid === person.jid,
            place: person.jid,
        })),
    ];

    for (const chat of listed) {
        const since = chat.place
            ? findNewestItemTime(db, { source: options.source, place: chat.place, thread: null })
            : null;
        const messages = await read(chat.query, since);
        if (!messages) {
            result.missing.push(`${chat.name}: no chat, or more than one, matches "${chat.query}"`);
            continue;
        }
        if (!messages.every(chat.isListed)) {
            result.missing.push(`${chat.name}: "${chat.query}" matched another chat, which is not read`);
            continue;
        }

        result.chats++;
        result.added += insertLedgerItems(
            db,
            messages.map(message => toItem(message, chat.name)),
        );
    }
    return result;

    function toItem(message: WhatsAppMessage, placeName: string): NewLedgerItem {
        return {
            source: options.source,
            sourceId: `${message.jid}/${message.id}`,
            place: message.jid,
            placeName,
            author: message.sender,
            title: shortenTitle(firstLine(message.text) || '(no text)'),
            link: null,
            happenedAt: new Date(Math.round(message.time * 1000)),
            syncedAt: options.now,
        };
    }
}

function fold(text: string): string {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}
