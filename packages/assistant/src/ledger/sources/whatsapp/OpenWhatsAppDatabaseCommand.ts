import { defineCommand } from '@nzyme/ioc/Command.js';
import type { WhatsAppDatabase } from '@nzyme/whatsapp-cli/openWhatsAppDatabase.js';
import { openWhatsAppDatabase } from '@nzyme/whatsapp-cli/openWhatsAppDatabase.js';

/**
 * Opens the WhatsApp desktop app's database on this Mac, read-only; the caller closes it. Throws a
 * `WhatsAppDatabaseError` saying what to do when the database is missing or cannot be read.
 */
export interface OpenWhatsAppDatabaseCommandShape {
    (): Promise<WhatsAppDatabase>;
}

/** `openWhatsAppDatabase` of `@nzyme/whatsapp-cli`. Tests and evals set a fake phone in its place, in the root container. */
export const OpenWhatsAppDatabaseCommand = defineCommand({
    name: 'OpenWhatsAppDatabaseCommand',
    setup(): OpenWhatsAppDatabaseCommandShape {
        return () => openWhatsAppDatabase();
    },
});
