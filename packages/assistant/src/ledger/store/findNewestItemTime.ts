import { and, eq, isNull, max } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/**
 * When the newest stored item of a place happened, or of one thread in it (`thread: null` for the place's top
 * level): where the place's sync goes on from. `null` when nothing is stored there yet.
 */
export function findNewestItemTime(
    db: LedgerDb,
    where: { source: string; place: string; thread: string | null },
): Date | null {
    const row = db
        .select({ newest: max(ledgerItems.happenedAt) })
        .from(ledgerItems)
        .where(
            and(
                eq(ledgerItems.source, where.source),
                eq(ledgerItems.place, where.place),
                where.thread == null ? isNull(ledgerItems.thread) : eq(ledgerItems.thread, where.thread),
            ),
        )
        .get();
    return row?.newest ?? null;
}
