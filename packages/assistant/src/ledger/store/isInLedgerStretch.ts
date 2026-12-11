import { and, eq } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerStretch } from './LedgerStoreTypes.js';
import { ledgerStretchConditions } from './utils/ledgerStretchConditions.js';

/**
 * Whether the item is one the stretch takes in. A thread reply never is: reading a channel shows no thread replies,
 * so each is read and marked on its own.
 */
export function isInLedgerStretch(db: LedgerDb, stretch: LedgerStretch, id: number): boolean {
    const row = db
        .select({ id: ledgerItems.id })
        .from(ledgerItems)
        .where(and(...ledgerStretchConditions(db, stretch), eq(ledgerItems.id, id)))
        .get();
    return row !== undefined;
}
