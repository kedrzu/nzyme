import { and, eq, inArray } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItemMatters } from '../ledgerSchema.js';

/** Removes the items' links to a matter, made by mistake. Returns how many links there were. */
export function unlinkLedgerItems(db: LedgerDb, ids: number[], matter: string): number {
    return db
        .delete(ledgerItemMatters)
        .where(and(inArray(ledgerItemMatters.itemId, ids), eq(ledgerItemMatters.matter, matter)))
        .returning({ itemId: ledgerItemMatters.itemId })
        .all().length;
}
