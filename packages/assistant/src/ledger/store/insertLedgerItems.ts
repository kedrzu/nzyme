import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { NewLedgerItem } from '../ledgerSchema.js';

/** Rows per insert statement, well under SQLite's limit of bound variables. */
const INSERT_CHUNK = 500;

/**
 * Stores items, skipping those already in the ledger (same source and source id), all or none. Returns how many were
 * new.
 */
export function insertLedgerItems(db: LedgerDb, items: NewLedgerItem[]): number {
    return db.transaction(tx => {
        let inserted = 0;
        for (const chunk of splitIntoChunks(items, INSERT_CHUNK)) {
            const rows = tx
                .insert(ledgerItems)
                .values(chunk)
                .onConflictDoNothing()
                .returning({ id: ledgerItems.id })
                .all();
            inserted += rows.length;
        }
        return inserted;
    });
}
