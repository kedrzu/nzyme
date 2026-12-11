import { inArray } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerProcessingResult } from './LedgerStoreTypes.js';
import { ledgerProcessedValues } from './utils/ledgerProcessedValues.js';

/**
 * Marks items processed with what they led to, replacing an earlier outcome. Without `told` they are untold again: an
 * item processed again, judged anew once a matter changed, has something new to bring up.
 */
export function markLedgerItemsProcessed(db: LedgerDb, ids: number[], result: LedgerProcessingResult) {
    db.update(ledgerItems)
        .set({ ...ledgerProcessedValues(result), toldAt: result.told ? result.at : null })
        .where(inArray(ledgerItems.id, ids))
        .run();
}
