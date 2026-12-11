import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItemMatters } from '../ledgerSchema.js';

/** Links items to a matter; a link that exists already stays as it is. */
export function linkLedgerItems(db: LedgerDb, ids: number[], matter: string, at: Date) {
    db.insert(ledgerItemMatters)
        .values(ids.map(itemId => ({ itemId, matter, linkedAt: at })))
        .onConflictDoNothing()
        .run();
}
