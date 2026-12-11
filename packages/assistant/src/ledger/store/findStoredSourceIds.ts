import { and, eq, inArray } from 'drizzle-orm';

import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** Rows per insert statement, well under SQLite's limit of bound variables. */
const INSERT_CHUNK = 500;

/** The source ids of the list already stored under the source. */
export function findStoredSourceIds(db: LedgerDb, source: string, sourceIds: string[]): Set<string> {
    const stored = new Set<string>();
    for (const chunk of splitIntoChunks(sourceIds, INSERT_CHUNK)) {
        const rows = db
            .select({ sourceId: ledgerItems.sourceId })
            .from(ledgerItems)
            .where(and(eq(ledgerItems.source, source), inArray(ledgerItems.sourceId, chunk)))
            .all();
        for (const row of rows) {
            stored.add(row.sourceId);
        }
    }
    return stored;
}
