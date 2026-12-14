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
import type { WhatsAppChatMatcher, WhatsAppChats } from './WhatsAppTypes.js';

/** Options of {@link defineWhatsAppLedgerSource}. */
export type WhatsAppLedgerSourceOptions =
    | {
          /** Every chat, chats never seen before included, except those `exclude` names. */
          chats: 'all';
          /**
           * The chats left out, loaded at every sync (the list may change between them); see
           * {@link WhatsAppChatMatcher} for what a matcher names. A chat is left out when any matcher hits it, and at
           * every sync the phone's chats are matched again, so one created later is caught. Their messages are never
           * read nor stored; what was stored before a chat was excluded stays. A matcher that hits no chat is fine.
           * The report line says how many chats were left out.
           */
          exclude?: () => Promise<WhatsAppChatMatcher[]>;
      }
    | {
          /** A function returns the only chats read, loaded at every sync (the list may change between them). */
          chats: () => Promise<WhatsAppChats>;
      };

/** What a WhatsApp message is stored as a ledger item from. */
export interface ToItemParams {
    message: WhatsAppMessage;
    /** The readable name of the message's chat. */
    placeName: string;
    /** When the sync storing the item runs. */
    now: Date;
}

/** What the all-chats read runs over. */
interface SyncAllChatsParams {
    db: WhatsAppDatabase;
    /** The chats left out, or `null` with no `exclude`. */
    matchers: WhatsAppChatMatcher[] | null;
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
 * With listed chats, only those are read, and no other: a listed person is the chat with their JID, a listed group the
 * group chat whose name equals it, compared folded (case and diacritics ignored) — never a one-to-one chat, never a name
 * fragment. Each chat goes on from its newest stored message; a listed chat that no chat or more than one matches is
 * reported as not synced, and the others still read.
 *
 * With `all`, one read of every chat from the newest stored message of any of them: the instant it shares with what is
 * stored comes again and is dropped by its id. A message the app receives late, with an older time, is missed. With
 * `exclude`, the chats its matchers hit (chats the app marks removed included) are left out of that read in the
 * database query. The one cursor is shared, so a chat taken back out of `exclude` comes in only from that cursor on,
 * and a chat created in the instant between listing the phone's chats and reading is not caught by that sync.
 *
 * A database that is missing or cannot be read fails the source, with the reader's message saying what to do.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppLedgerSource(options: WhatsAppLedgerSourceOptions): LedgerSource {
    const source = 'whatsapp';
    const { chats } = options;
    const exclude = options.chats === 'all' ? options.exclude : undefined;
    return defineLedgerSource({
        name: source,
        deps: { items: LedgerItems, open: OpenWhatsAppDatabaseCommand },
        setup({ items, open }): LedgerSourceShape {
            return { sync };

            async function sync(now: Date): Promise<LedgerSyncReport> {
                // The list first: a list that cannot be loaded fails the source before the database is opened.
                const listedChats = chats === 'all' ? null : await chats();
                const matchers = exclude ? await exclude() : null;
                const db = await open();
                try {
                    return listedChats
                        ? syncListedChats({ db, listedChats, now })
                        : syncAllChats({ db, matchers, now });
                } finally {
                    db.close();
                }
            }

            function syncAllChats({ db, matchers, now }: SyncAllChatsParams): LedgerSyncReport {
                const since = items.findNewestSourceTime(source) ?? undefined;
                // Removed chats too: their messages are still read when no chat is named.
                const excluded = matchers
                    ? db
                          .listChats({ includeRemoved: true })
                          .filter(chat => matchers.some(matcher => matchesChat(chat, matcher)))
                    : [];
                const messages = db.readMessages(matchers ? { since, exclude: excluded } : { since });
                const added = items.insert(
                    messages.map(message => toItem({ message, placeName: message.chat ?? message.jid, now })),
                );
                const chatCount = new Set(messages.map(message => message.jid)).size;
                const leftOut = matchers ? `; ${excluded.length} chats left out` : '';
                return { lines: [`${added} new items from ${chatCount} chats${leftOut}`] };
            }

            function syncListedChats({ db, listedChats, now }: SyncListedChatsParams): LedgerSyncReport {
                const phoneChats = db.listChats();
                const listed = [
                    ...listedChats.groups.map(name => ({
                        name,
                        query: name,
                        // Only a group: a one-to-one chat whose contact has the group's name is not the chat listed.
                        matches: phoneChats.filter(
                            chat => chat.kind === 'group' && foldText(chat.name ?? '') === foldText(name),
                        ),
                    })),
                    ...listedChats.people.map(person => ({
                        name: person.name,
                        query: person.jid,
                        matches: phoneChats.filter(chat => chat.jid === person.jid),
                    })),
                ];

                let chatCount = 0;
                let added = 0;
                const missing: string[] = [];
                for (const { name, query, matches } of listed) {
                    const chat = matches.length === 1 ? matches[0] : undefined;
                    if (!chat) {
                        missing.push(
                            matches.length === 0
                                ? `${name}: no chat matches "${query}"`
                                : `${name}: ${matches.length} chats match "${query}"`,
                        );
                        continue;
                    }

                    // From the chat's own items: another chat stored under the same name is not this one.
                    const since = items.findNewestPlaceTime({ source, place: chat.jid, thread: null });
                    const messages = db.readMessages({ chat, since: since ?? undefined });
                    chatCount++;
                    added += items.insert(messages.map(message => toItem({ message, placeName: name, now })));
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

/** Whether a matcher names the chat; see {@link WhatsAppChatMatcher}. */
function matchesChat(chat: WhatsAppChat, matcher: WhatsAppChatMatcher): boolean {
    if (typeof matcher === 'function') {
        return matcher(chat);
    }
    if (typeof matcher === 'string') {
        if (matcher.includes('@')) {
            return chat.jid === matcher;
        }

        return chat.name != null && foldText(chat.name) === foldText(matcher);
    }

    // `search` ignores a `g` or `y` flag's lastIndex, so one matcher gives the same answer for every chat.
    return chat.name != null && chat.name.search(matcher) !== -1;
}
