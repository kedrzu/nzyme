import { and, eq, lt, lte, or } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerItem } from '../ledgerSchema.js';
import type { LedgerProcessingResult, LedgerStretch } from './LedgerStoreTypes.js';
import { ledgerItemStateCondition } from './utils/ledgerItemStateCondition.js';
import { ledgerProcessedValues } from './utils/ledgerProcessedValues.js';
import { ledgerStretchConditions } from './utils/ledgerStretchConditions.js';

/** The stretch to mark, and the item read last in it. */
export interface MarkNewLedgerItemsProcessedFilter extends LedgerStretch {
    through: LedgerItem;
}

/**
 * Marks processed the new items the stretch takes in, from the oldest up to and including `through` in the order
 * `list` prints them, so a stretch the agent has read is marked at once and nothing after it. Thread replies stay new,
 * and items already processed keep their outcome. Returns how many were marked.
 */
export function markNewLedgerItemsProcessed(
    db: LedgerDb,
    filter: MarkNewLedgerItemsProcessedFilter,
    result: LedgerProcessingResult,
): number {
    const { through, ...stretch } = filter;
    const upToThrough = or(
        lt(ledgerItems.happenedAt, through.happenedAt),
        and(eq(ledgerItems.happenedAt, through.happenedAt), lte(ledgerItems.id, through.id)),
    );
    return db
        .update(ledgerItems)
        .set(ledgerProcessedValues(result))
        .where(and(...ledgerStretchConditions(db, stretch), ledgerItemStateCondition('new'), upToThrough))
        .returning({ id: ledgerItems.id })
        .all().length;
}
