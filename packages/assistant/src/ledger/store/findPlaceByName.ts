import { and, eq } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/** The id of the place a source's items carry under that readable name; `null` when none does. */
export function findPlaceByName(db: LedgerDb, source: string, placeName: string): string | null {
    const row = db
        .select({ place: ledgerItems.place })
        .from(ledgerItems)
        .where(and(eq(ledgerItems.source, source), eq(ledgerItems.placeName, placeName)))
        .limit(1)
        .get();
    return row?.place ?? null;
}
