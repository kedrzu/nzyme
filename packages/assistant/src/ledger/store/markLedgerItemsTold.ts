import { inArray } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** Marks items brought up with the person. */
export function markLedgerItemsTold(db: LedgerDb, ids: number[], at: Date) {
    db.update(ledgerItems).set({ toldAt: at }).where(inArray(ledgerItems.id, ids)).run();
}
