import { and, asc, count } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerItem } from '../ledgerSchema.js';
import type { LedgerItemFilter } from './LedgerStoreTypes.js';
import { buildLedgerItemConditions } from './utils/buildLedgerItemConditions.js';

/** The items matching the filter, oldest first, and how many match in all. */
export function listLedgerItems(db: LedgerDb, filter: LedgerItemFilter): { items: LedgerItem[]; total: number } {
    const where = and(...buildLedgerItemConditions(db, filter));
    const total = db.select({ total: count() }).from(ledgerItems).where(where).get()?.total ?? 0;
    const items = db
        .select()
        .from(ledgerItems)
        .where(where)
        .orderBy(asc(ledgerItems.happenedAt), asc(ledgerItems.id))
        .limit(filter.limit)
        .all();
    return { items, total };
}
