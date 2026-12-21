import type { SQL } from 'drizzle-orm';
import { and, asc, eq, isNull, lte } from 'drizzle-orm';

import { defineService } from '@nzyme/ioc/Service.js';

import { LedgerDatabase } from './LedgerDatabase.js';
import type { LedgerItem } from './ledgerSchema.js';
import { ledgerDeferrals, ledgerItems } from './ledgerSchema.js';

/** An open deferral, with the item it puts off. */
export interface LedgerDeferral {
    id: number;
    /** The item as the ledger has it now. */
    item: LedgerItem;
    /** From when it is dealt with. */
    until: Date;
    /** What to look at when the item comes back. */
    note: string | null;
    /** When the item was deferred. */
    createdAt: Date;
}

/** What {@link LedgerDeferralsShape.defer} takes: the item, until when, and when it was put off. */
export interface LedgerDeferParams {
    itemId: number;
    until: Date;
    note: string | null;
    at: Date;
}

/** What {@link LedgerDeferralsShape.finish} takes: the deferral, what was done, and when. */
export interface LedgerFinishParams {
    /** The deferral's own id, not its item's. */
    id: number;
    /** `review` returns the item to the queue; anything else (`gone`, a handler's action) is only recorded. */
    result: string;
    at: Date;
}

/** The ledger's deferrals: the items put off until a day, at most one open deferral each. */
export interface LedgerDeferralsShape {
    /** Defers an item, replacing the open deferral it had. */
    defer(params: LedgerDeferParams): void;
    /** Everything still deferred, the soonest first. */
    listOpen(): LedgerDeferral[];
    /** What has expired by the time, that very moment included, the soonest first. */
    listExpired(at: Date): LedgerDeferral[];
    /**
     * Closes a deferral. With `review` its item is new again, neither processed nor told, and keeps its matters.
     * Throws when the deferral is no longer open: closed or replaced by another process meanwhile.
     */
    finish(params: LedgerFinishParams): void;
}

/** The deferrals of the ledger at `LedgerDatabasePath`. */
export const LedgerDeferrals = defineService({
    name: 'LedgerDeferrals',
    deps: { db: LedgerDatabase },
    setup({ db }): LedgerDeferralsShape {
        return { defer, listOpen, listExpired, finish };

        function defer({ itemId, until, note, at }: LedgerDeferParams) {
            db.transaction(tx => {
                // Replaced by a new row, never updated: an `expire` still holding the old one then fails to finish it
                // instead of closing the new day.
                tx.delete(ledgerDeferrals)
                    .where(and(eq(ledgerDeferrals.itemId, itemId), isNull(ledgerDeferrals.doneAt)))
                    .run();
                tx.insert(ledgerDeferrals).values({ itemId, until, note, createdAt: at }).run();
            });
        }

        function listOpen() {
            return selectOpen();
        }

        function listExpired(at: Date) {
            return selectOpen(lte(ledgerDeferrals.until, at));
        }

        function finish({ id, result, at }: LedgerFinishParams) {
            db.transaction(tx => {
                const finished = tx
                    .update(ledgerDeferrals)
                    .set({ doneAt: at, result })
                    .where(and(eq(ledgerDeferrals.id, id), isNull(ledgerDeferrals.doneAt)))
                    .returning({ itemId: ledgerDeferrals.itemId })
                    .get();
                if (!finished) {
                    throw new Error('Its deferral was closed or replaced meanwhile');
                }
                if (result === 'review') {
                    tx.update(ledgerItems)
                        .set({ processedAt: null, outcome: null, outcomeLink: null, toldAt: null })
                        .where(eq(ledgerItems.id, finished.itemId))
                        .run();
                }
            });
        }

        function selectOpen(condition?: SQL): LedgerDeferral[] {
            return db
                .select({
                    id: ledgerDeferrals.id,
                    item: ledgerItems,
                    until: ledgerDeferrals.until,
                    note: ledgerDeferrals.note,
                    createdAt: ledgerDeferrals.createdAt,
                })
                .from(ledgerDeferrals)
                .innerJoin(ledgerItems, eq(ledgerItems.id, ledgerDeferrals.itemId))
                .where(and(isNull(ledgerDeferrals.doneAt), condition))
                .orderBy(asc(ledgerDeferrals.until), asc(ledgerDeferrals.id))
                .all();
        }
    },
});
