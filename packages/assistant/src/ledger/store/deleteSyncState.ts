import { and, eq } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerSyncState } from '../ledgerSchema.js';

/** Forgets a value the source's sync stored, once there is nothing left to go on from. */
export function deleteSyncState(db: LedgerDb, source: string, key: string) {
    db.delete(ledgerSyncState)
        .where(and(eq(ledgerSyncState.source, source), eq(ledgerSyncState.key, key)))
        .run();
}
