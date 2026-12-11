import type { SQL } from 'drizzle-orm';
import { asc, desc, inArray, max, sql } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';
import type { LedgerPlaceStatus } from './LedgerStoreTypes.js';
import { ledgerItemStateCondition } from './utils/ledgerItemStateCondition.js';

/**
 * Counts per source and place, of places with anything new, untold or in triage; one row per source for the sources
 * counted whole (`countedWhole`: their places, such as mail threads, are too many to list), its place empty.
 */
export function countLedgerStatus(db: LedgerDb, countedWhole: readonly string[]): LedgerPlaceStatus[] {
    const isNew = ledgerItemStateCondition('new');
    const isUntold = ledgerItemStateCondition('untold');
    const isTriage = ledgerItemStateCondition('triage');
    const isCountedWhole = inArray(ledgerItems.source, [...countedWhole]);
    const place = sql<string>`case when ${isCountedWhole} then '' else ${ledgerItems.place} end`;
    const placeName = sql<string>`case when ${isCountedWhole} then '' else max(${ledgerItems.placeName}) end`;

    const rows = db
        .select({
            source: ledgerItems.source,
            place,
            placeName,
            new: countWhere(isNew),
            untold: countWhere(isUntold),
            triage: countWhere(isTriage),
        })
        .from(ledgerItems)
        .groupBy(ledgerItems.source, place)
        .orderBy(asc(ledgerItems.source), desc(countWhere(isNew)), asc(max(ledgerItems.placeName)))
        .all();

    return rows
        .map(row => ({ ...row, placeName: row.placeName ?? row.place }))
        .filter(row => row.new > 0 || row.untold > 0 || row.triage > 0);
}

function countWhere(condition: SQL | undefined) {
    return sql<number>`sum(case when ${condition} then 1 else 0 end)`.mapWith(Number);
}
