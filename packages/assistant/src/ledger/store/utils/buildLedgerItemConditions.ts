import type { SQL } from 'drizzle-orm';
import { eq, gte, inArray, or, sql } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

import type { LedgerDb } from '../../openLedgerDatabase.js';
import { ledgerItemMatters, ledgerItems } from '../../ledgerSchema.js';
import type { LedgerItemFilter } from '../LedgerStoreTypes.js';
import { ledgerItemStateCondition } from './ledgerItemStateCondition.js';

/** The conditions an item matching the filter meets, `limit` aside. */
export function buildLedgerItemConditions(db: LedgerDb, filter: Omit<LedgerItemFilter, 'limit'>): SQL[] {
    const conditions: (SQL | undefined)[] = [];

    if (filter.state) {
        conditions.push(ledgerItemStateCondition(filter.state));
    }

    if (filter.source) {
        conditions.push(eq(ledgerItems.source, filter.source));
    }
    if (filter.place) {
        const name = filter.place.replace(/^#/, '');
        conditions.push(
            or(
                eq(ledgerItems.place, filter.place),
                eq(ledgerItems.placeName, name),
                eq(ledgerItems.placeName, `#${name}`),
            ),
        );
    }
    if (filter.author) {
        conditions.push(eq(ledgerItems.author, filter.author));
    }
    if (filter.since) {
        conditions.push(gte(ledgerItems.happenedAt, filter.since));
    }
    if (filter.matter) {
        const linked = db
            .select({ itemId: ledgerItemMatters.itemId })
            .from(ledgerItemMatters)
            .where(eq(ledgerItemMatters.matter, filter.matter));
        conditions.push(inArray(ledgerItems.id, linked));
    }
    if (filter.outcome) {
        conditions.push(eq(ledgerItems.outcome, filter.outcome));
    }
    for (const word of filter.search?.split(/\s+/).filter(Boolean) ?? []) {
        const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
        conditions.push(
            or(
                likeEscaped(ledgerItems.title, pattern),
                likeEscaped(ledgerItems.placeName, pattern),
                likeEscaped(ledgerItems.author, pattern),
            ),
        );
    }

    return conditions.filter(condition => condition !== undefined);
}

/** `LIKE` with a backslash escaping `%` and `_`, so a searched word matches only itself. */
function likeEscaped(column: SQLiteColumn, pattern: string): SQL {
    return sql`${column} like ${pattern} escape '\\'`;
}
