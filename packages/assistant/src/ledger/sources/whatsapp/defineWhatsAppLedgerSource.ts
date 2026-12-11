import type { LedgerSource, LedgerSyncReport } from '../../LedgerSource.js';
import { createWhatsAppAllChatsReader } from './createWhatsAppAllChatsReader.js';
import { createWhatsAppReader } from './createWhatsAppReader.js';
import { syncAllWhatsAppChats } from './syncAllWhatsAppChats.js';
import { syncWhatsApp } from './syncWhatsApp.js';
import type { WhatsAppAllChatsReader, WhatsAppChats, WhatsAppReader } from './WhatsAppTypes.js';

/** Options of {@link defineWhatsAppLedgerSource}: its name, and which chats it reads through what. */
export type WhatsAppLedgerSourceOptions = WhatsAppLedgerSourceCommonOptions &
    (WhatsAppListedChatsOptions | WhatsAppAllChatsOptions);

/** What every WhatsApp source takes. */
export interface WhatsAppLedgerSourceCommonOptions {
    /** The source's name; `whatsapp` by default. */
    name?: string;
}

/** Only the listed chats are read, never any other. */
export interface WhatsAppListedChatsOptions {
    /** The chats to read, loaded at every sync (the list may change between them). */
    chats: () => Promise<WhatsAppChats>;
    /** The `whatsapp` skill's `wa.py`, or a reader in its place (a fake). */
    reader: string | WhatsAppReader;
}

/** Every chat is read, chats never seen before included. */
export interface WhatsAppAllChatsOptions {
    chats: 'all';
    /** The `whatsapp` skill's `wa.py`, or a reader in its place (a fake). */
    reader: string | WhatsAppAllChatsReader;
}

/**
 * The person's WhatsApp, read from the desktop app on their Mac, as a ledger source: each message an item placed at
 * its chat. It reads the listed chats only, or every chat (`chats: 'all'`). A listed chat that cannot be read is
 * reported as not synced; the app missing fails the source.
 * @__NO_SIDE_EFFECTS__
 */
export function defineWhatsAppLedgerSource(options: WhatsAppLedgerSourceOptions): LedgerSource {
    const name = options.name ?? 'whatsapp';
    return {
        name,
        sync: async ({ db, now }): Promise<LedgerSyncReport> => {
            if (options.chats === 'all') {
                const read =
                    typeof options.reader === 'string' ? createWhatsAppAllChatsReader(options.reader) : options.reader;
                const result = await syncAllWhatsAppChats(read, db, { source: name, now });
                return { lines: [`${result.added} new items from ${result.chats} chats`] };
            }
            const read = typeof options.reader === 'string' ? createWhatsAppReader(options.reader) : options.reader;
            const result = await syncWhatsApp(read, db, { source: name, chats: await options.chats(), now });
            return { lines: [`${result.added} new items from ${result.chats} chats`], gaps: result.missing };
        },
    };
}
