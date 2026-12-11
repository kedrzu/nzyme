import { eq, max } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** When the newest stored item of a source happened, wherever it is; `null` when the source has none. */
export function findNewestSourceTime(db: LedgerDb, source: string): Date | null {
    const row = db
        .select({ newest: max(ledgerItems.happenedAt) })
        .from(ledgerItems)
        .where(eq(ledgerItems.source, source))
        .get();
    return row?.newest ?? null;
}
