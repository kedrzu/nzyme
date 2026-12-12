import type { WhatsAppDatabase } from '@nzyme/whatsapp-cli/openWhatsAppDatabase.js';
import { foldText } from '@nzyme/whatsapp-cli/utils/foldText.js';
import type { WhatsAppChat, WhatsAppMessage } from '@nzyme/whatsapp-cli/WhatsAppTypes.js';

import { LedgerItems } from '../../LedgerItems.js';
import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { firstLine } from '../../utils/firstLine.js';
import { shortenTitle } from '../../utils/shortenTitle.js';
import { OpenWhatsAppDatabaseCommand } from './OpenWhatsAppDatabaseCommand.js';
import type { WhatsAppChats } from './WhatsAppTypes.js';

/** Options of {@link defineWhatsAppLedgerSource}. */
export interface WhatsAppLedgerSourceOptions {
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

/** What a listed chat is read from. */
interface SyncListedChatsParams {
    db: WhatsAppDatabase;
    listedChats: WhatsAppChats;
    now: Date;
}

/**
 * The person's WhatsApp, read in-process from the desktop app's database on their Mac (`@nzyme/whatsapp-cli`, opened
 * through {@link OpenWhatsAppDatabaseCommand}), as a ledger source: each message an item placed at its chat.
 *
 * With listed chats, only those are read, and no other: a chat is read only when the list names it, never searched for
 * across chats, and a chat the query finds that is not the one listed is not read. Each chat goes on from its newest
 * stored message; a listed chat not found, or matched by more than one, is reported as not synced, and the others
 * still read.
 *
 * With `all`, one read of every chat from the newest stored message of any of them: the instant it shares with what is
 * stored comes again and is dropped by its id. A message the app receives late, with an older time, is missed.
 *
 * A database that is missing or cannot be read fails the source, with the reader's message saying what to do.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppLedgerSource(options: WhatsAppLedgerSourceOptions): LedgerSource {
    const source = 'whatsapp';
    const { chats } = options;
    return defineLedgerSource({
        name: source,
        deps: { items: LedgerItems, open: OpenWhatsAppDatabaseCommand },
        setup({ items, open }): LedgerSourceShape {
            return { sync };

            async function sync(now: Date): Promise<LedgerSyncReport> {
                // The list first: a list that cannot be loaded fails the source before the database is opened.
                const listedChats = chats === 'all' ? null : await chats();
                const db = await open();
                try {
                    return listedChats ? syncListedChats({ db, listedChats, now }) : syncAllChats(db, now);
                } finally {
                    db.close();
                }
            }

            function syncAllChats(db: WhatsAppDatabase, now: Date): LedgerSyncReport {
                const messages = db.readMessages({ since: items.findNewestSourceTime(source) ?? undefined });
                const added = items.insert(
                    messages.map(message => toItem({ message, placeName: message.chat ?? message.jid, now })),
                );
                const chatCount = new Set(messages.map(message => message.jid)).size;
                return { lines: [`${added} new items from ${chatCount} chats`] };
            }

            function syncListedChats({ db, listedChats, now }: SyncListedChatsParams): LedgerSyncReport {
                const listed = [
                    ...listedChats.groups.map(name => ({
                        query: name,
                        name,
                        // Only a group: a one-to-one chat whose contact has the group's name is not the chat listed.
                        isListed: (chat: WhatsAppChat) =>
                            chat.kind === 'group' && foldText(chat.name ?? '') === foldText(name),
                    })),
                    ...listedChats.people.map(person => ({
                        query: person.jid,
                        name: person.name,
                        isListed: (chat: WhatsAppChat) => chat.jid === person.jid,
                    })),
                ];

                let chatCount = 0;
                let added = 0;
                const missing: string[] = [];
                for (const listedChat of listed) {
                    const lookup = db.findChat(listedChat.query);
                    if (lookup.status === 'notFound') {
                        missing.push(`${listedChat.name}: no chat matches "${listedChat.query}"`);
                        continue;
                    }
                    if (lookup.status === 'ambiguous') {
                        missing.push(
                            `${listedChat.name}: ${lookup.candidates.length} chats match "${listedChat.query}"`,
                        );
                        continue;
                    }
                    if (!listedChat.isListed(lookup.chat)) {
                        missing.push(
                            `${listedChat.name}: "${listedChat.query}" matched another chat, which is not read`,
                        );
                        continue;
                    }

                    // From the found chat's own items: another chat stored under the same name is not this one.
                    const since = items.findNewestPlaceTime({ source, place: lookup.chat.jid, thread: null });
                    const messages = db.readMessages({ chat: lookup.chat, since: since ?? undefined });
                    chatCount++;
                    added += items.insert(
                        messages.map(message => toItem({ message, placeName: listedChat.name, now })),
                    );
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
                    happenedAt: message.time,
                    syncedAt: now,
                };
            }
        },
    });
}
