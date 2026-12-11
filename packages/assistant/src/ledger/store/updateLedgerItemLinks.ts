import { and, eq, isNull, ne, or } from 'drizzle-orm';

import type { LedgerDb } from '../openLedgerDatabase.js';
import { ledgerItems } from '../ledgerSchema.js';

/**
 * Points stored items of the source at a new link, by source id: a meeting's item at its Outline document once the
 * document has one. Returns how many items changed.
 */
export function updateLedgerItemLinks(db: LedgerDb, source: string, links: ReadonlyMap<string, string>): number {
    return db.transaction(tx => {
        let updated = 0;
        for (const [sourceId, link] of links) {
            const rows = tx
                .update(ledgerItems)
                .set({ link })
                .where(
                    and(
                        eq(ledgerItems.source, source),
                        eq(ledgerItems.sourceId, sourceId),
                        or(isNull(ledgerItems.link), ne(ledgerItems.link, link)),
                    ),
                )
                .returning({ id: ledgerItems.id })
                .all();
            updated += rows.length;
        }
        return updated;
    });
}
