import { asc, eq } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItemMatters, ledgerItems } from '../ledgerSchema.js';
import type { LedgerItem } from '../ledgerSchema.js';

/** One item with the matters it is linked to, or `null` when no item has that id. */
export function getLedgerItem(db: LedgerDb, id: number): { item: LedgerItem; matters: string[] } | null {
    const item = db.select().from(ledgerItems).where(eq(ledgerItems.id, id)).get();
    if (!item) {
        return null;
    }

    const matters = db
        .select({ matter: ledgerItemMatters.matter })
        .from(ledgerItemMatters)
        .where(eq(ledgerItemMatters.itemId, id))
        .orderBy(asc(ledgerItemMatters.linkedAt))
        .all()
        .map(row => row.matter);
    return { item, matters };
}
