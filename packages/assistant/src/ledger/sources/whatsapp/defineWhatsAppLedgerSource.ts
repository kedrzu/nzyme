import { assert } from '@nzyme/utils/assert.js';

import { LedgerItems } from '../../LedgerItems.js';
import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { firstLine } from '../../utils/firstLine.js';
import { shortenTitle } from '../../utils/shortenTitle.js';
import { ReadWhatsAppCommand } from './ReadWhatsAppCommand.js';
import type { WhatsAppChats, WhatsAppMessage } from './WhatsAppTypes.js';

/** Options of {@link defineWhatsAppLedgerSource}. */
export interface WhatsAppLedgerSourceOptions {
    /** The source's name; `whatsapp` by default. */
    name?: string;
    /** The `whatsapp` skill's `wa.py`, which reads the desktop app's database read-only. */
    script: string;
    /**
     * `all` reads every chat, chats never seen before included; a function returns the only chats read, loaded at
     * every sync (the list may change between them).
     */
    chats: 'all' | (() => Promise<WhatsAppChats>);
}

/** What a WhatsApp message is stored as a ledger item from. */
export interface ToItemParams {
    message: WhatsAppMessage;
    /** The readable name of the message's chat. */
    placeName: string;
    /** When the sync storing the item runs. */
    now: Date;
}

/**
 * The person's WhatsApp, read from the desktop app on their Mac through {@link ReadWhatsAppCommand}, as a ledger
 * source: each message an item placed at its chat.
 *
 * With listed chats, only those are read, and no other: a chat is read only when the list names it, never searched for
 * across chats, and a chat the reader answers with that is not the one listed is dropped. Each chat goes on from its
 * newest stored message; a listed chat that cannot be read is reported as not synced, and the others still read.
 *
 * With `all`, one read of every chat from the newest stored message of any of them: the minute it shares with what is
 * stored comes again and is dropped by its id. A message the app receives late, with an older time, is missed.
 *
 * The app missing fails the source.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppLedgerSource(options: WhatsAppLedgerSourceOptions): LedgerSource {
    const source = options.name ?? 'whatsapp';
    const { script, chats } = options;
    return defineLedgerSource({
        name: source,
        deps: { items: LedgerItems, read: ReadWhatsAppCommand },
        setup({ items, read }): LedgerSourceShape {
            return { sync };

            function sync(now: Date): Promise<LedgerSyncReport> {
                return chats === 'all' ? syncAllChats(now) : syncListedChats(now, chats);
            }

            async function syncAllChats(now: Date): Promise<LedgerSyncReport> {
                const messages = await read({ script, since: items.findNewestSourceTime(source) });
                // `null` means a chat not found, and no chat is named here.
                assert(messages, 'wa.py found no chat to read while asked for every chat');
                const added = items.insert(
                    messages.map(message => toItem({ message, placeName: message.chat ?? message.jid, now })),
                );
                const chatCount = new Set(messages.map(message => message.jid)).size;
                return { lines: [`${added} new items from ${chatCount} chats`] };
            }

            async function syncListedChats(
                now: Date,
                loadChats: () => Promise<WhatsAppChats>,
            ): Promise<LedgerSyncReport> {
                const listedChats = await loadChats();
                const listed = [
                    ...listedChats.groups.map(name => ({
                        query: name,
                        name,
                        isListed: (message: WhatsAppMessage) => fold(message.chat ?? '') === fold(name),
                        place: items.findPlaceByName(source, name),
                    })),
                    ...listedChats.people.map(person => ({
                        query: person.jid,
                        name: person.name,
                        isListed: (message: WhatsAppMessage) => message.jid === person.jid,
                        place: person.jid,
                    })),
                ];

                let chatCount = 0;
                let added = 0;
                const missing: string[] = [];
                for (const chat of listed) {
                    const since = chat.place
                        ? items.findNewestPlaceTime({ source, place: chat.place, thread: null })
                        : null;
                    const messages = await read({ script, chat: chat.query, since });
                    if (!messages) {
                        missing.push(`${chat.name}: no chat, or more than one, matches "${chat.query}"`);
                        continue;
                    }
                    if (!messages.every(chat.isListed)) {
                        missing.push(`${chat.name}: "${chat.query}" matched another chat, which is not read`);
                        continue;
                    }

                    chatCount++;
                    added += items.insert(messages.map(message => toItem({ message, placeName: chat.name, now })));
                }
                return { lines: [`${added} new items from ${chatCount} chats`], gaps: missing };
            }

            function toItem({ message, placeName, now }: ToItemParams): NewLedgerItem {
                return {
                    source,
                    sourceId: `${message.jid}/${message.id}`,
                    place: message.jid,
                    placeName,
                    author: message.sender,
                    title: shortenTitle(firstLine(message.text) || '(no text)'),
                    link: null,
                    happenedAt: new Date(Math.round(message.time * 1000)),
                    syncedAt: now,
                };
            }
        },
    });
}

/** The text with accents dropped and lowercased, so chat names compare regardless of either. */
function fold(text: string): string {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}
