import { and, eq } from 'drizzle-orm';

import { assert } from '@nzyme/utils/assert.js';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerItem, NewLedgerItem } from '../ledgerSchema.js';

/** Stores one item, or finds the one already stored under its source id. */
export function recordLedgerItem(db: LedgerDb, item: NewLedgerItem): { item: LedgerItem; created: boolean } {
    const created = db.insert(ledgerItems).values(item).onConflictDoNothing().returning().get();
    if (created) {
        return { item: created, created: true };
    }

    const existing = db
        .select()
        .from(ledgerItems)
        .where(and(eq(ledgerItems.source, item.source), eq(ledgerItems.sourceId, item.sourceId)))
        .get();
    assert(existing, 'an item that conflicted on its source id is stored');
    return { item: existing, created: false };
}
