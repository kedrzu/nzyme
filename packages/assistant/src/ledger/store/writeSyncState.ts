import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerSyncState } from '../ledgerSchema.js';

/** Stores where the source's sync goes on from, replacing what was there. */
export function writeSyncState(db: LedgerDb, source: string, key: string, value: string, at: Date) {
    db.insert(ledgerSyncState)
        .values({ source, key, value, updatedAt: at })
        .onConflictDoUpdate({ target: [ledgerSyncState.source, ledgerSyncState.key], set: { value, updatedAt: at } })
        .run();
}
