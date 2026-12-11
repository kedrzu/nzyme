import { and, eq } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerSyncState } from '../ledgerSchema.js';

/** A value the source's sync stored to go on from, or `null` when it has none yet. */
export function readSyncState(db: LedgerDb, source: string, key: string): string | null {
    const row = db
        .select({ value: ledgerSyncState.value })
        .from(ledgerSyncState)
        .where(and(eq(ledgerSyncState.source, source), eq(ledgerSyncState.key, key)))
        .get();
    return row?.value ?? null;
}
