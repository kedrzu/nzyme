import { eq, min } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** When the first item of a source still stored was synced: when its first sync ran. `null` when it has none. */
export function findFirstSyncTime(db: LedgerDb, source: string): Date | null {
    const row = db
        .select({ first: min(ledgerItems.syncedAt) })
        .from(ledgerItems)
        .where(eq(ledgerItems.source, source))
        .get();
    return row?.first ?? null;
}
