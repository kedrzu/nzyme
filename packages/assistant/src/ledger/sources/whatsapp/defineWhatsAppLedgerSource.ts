import { assert } from '@nzyme/utils/assert.js';

import { LedgerDatabase } from '../../LedgerDatabase.js';
import type { LedgerSource, LedgerSyncReport } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { ReadWhatsAppCommand } from './ReadWhatsAppCommand.js';
import { syncAllWhatsAppChats } from './syncAllWhatsAppChats.js';
import { syncWhatsApp } from './syncWhatsApp.js';
import type { WhatsAppChats } from './WhatsAppTypes.js';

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

/**
 * The person's WhatsApp, read from the desktop app on their Mac through {@link ReadWhatsAppCommand}, as a ledger
 * source: each message an item placed at its chat. A listed chat that cannot be read is reported as not synced; the
 * app missing fails the source.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppLedgerSource(options: WhatsAppLedgerSourceOptions): LedgerSource {
    const name = options.name ?? 'whatsapp';
    const { script, chats } = options;
    return defineLedgerSource({
        name,
        deps: { db: LedgerDatabase, read: ReadWhatsAppCommand },
        setup: ({ db, read }) => ({
            async sync(now): Promise<LedgerSyncReport> {
                if (chats === 'all') {
                    const result = await syncAllWhatsAppChats(
                        async since => {
                            const messages = await read({ script, since });
                            // `null` means a chat not found, and no chat is named here.
                            assert(messages, 'wa.py found no chat to read while asked for every chat');
                            return messages;
                        },
                        db,
                        { source: name, now },
                    );
                    return { lines: [`${result.added} new items from ${result.chats} chats`] };
                }
                const result = await syncWhatsApp((chat, since) => read({ script, chat, since }), db, {
                    source: name,
                    chats: await chats(),
                    now,
                });
                return { lines: [`${result.added} new items from ${result.chats} chats`], gaps: result.missing };
            },
        }),
    });
}
