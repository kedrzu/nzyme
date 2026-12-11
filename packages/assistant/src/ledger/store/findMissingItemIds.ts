import { inArray } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** The ids of the list that name no item. */
export function findMissingItemIds(db: LedgerDb, ids: number[]): number[] {
    const found = new Set(
        db
            .select({ id: ledgerItems.id })
            .from(ledgerItems)
            .where(inArray(ledgerItems.id, ids))
            .all()
            .map(row => row.id),
    );
    return ids.filter(id => !found.has(id));
}
