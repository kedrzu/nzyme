import type { SQL } from 'drizzle-orm';
import { and, asc, eq, isNull, lte, ne } from 'drizzle-orm';

import { defineService } from '@nzyme/ioc/Service.js';

import { LedgerDatabase } from './LedgerDatabase.js';
import type { LedgerDeferralAction, LedgerItem } from './ledgerSchema.js';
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
    /** What is done then, in order; empty returns the item to the queue. */
    actions: readonly LedgerDeferralAction[];
    /** When the item was deferred. */
    createdAt: Date;
}

/** What {@link LedgerDeferralsShape.defer} takes: the item, until when, what is done then, and when it was put off. */
export interface LedgerDeferParams {
    itemId: number;
    until: Date;
    note: string | null;
    actions: readonly LedgerDeferralAction[];
    at: Date;
}

/** What {@link LedgerDeferralsShape.finish} takes: the deferral, what was done, and when. */
export interface LedgerFinishParams {
    /** The deferral's own id, not its item's. */
    id: number;
    /** `done` when its actions were done, `review` to return the item to the queue, `gone` when nothing was left. */
    result: 'done' | 'review' | 'gone';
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
     * The other items of the deferred item's place whose own actions are due by the end of the same local day and are
     * still to be done or `done`, by each one's latest deferral. What reached the place with them is accounted for, so
     * it is no news to this deferral; an item put off for `review` is not among them.
     */
    listPlannedSiblings(deferral: LedgerDeferral): LedgerItem[];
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
        return { defer, listOpen, listExpired, listPlannedSiblings, finish };

        function defer({ itemId, until, note, actions, at }: LedgerDeferParams) {
            db.transaction(tx => {
                // Replaced by a new row, never updated: an `expire` still holding the old one then fails to finish it
                // instead of closing the new day.
                tx.delete(ledgerDeferrals)
                    .where(and(eq(ledgerDeferrals.itemId, itemId), isNull(ledgerDeferrals.doneAt)))
                    .run();
                tx.insert(ledgerDeferrals).values({ itemId, until, note, actions, createdAt: at }).run();
            });
        }

        function listOpen() {
            return selectOpen();
        }

        function listExpired(at: Date) {
            return selectOpen(lte(ledgerDeferrals.until, at));
        }

        function listPlannedSiblings({ item, until }: LedgerDeferral) {
            const latest = new Map(
                db
                    .select({ item: ledgerItems, deferral: ledgerDeferrals })
                    .from(ledgerDeferrals)
                    .innerJoin(ledgerItems, eq(ledgerItems.id, ledgerDeferrals.itemId))
                    .where(
                        and(
                            eq(ledgerItems.source, item.source),
                            eq(ledgerItems.place, item.place),
                            ne(ledgerItems.id, item.id),
                        ),
                    )
                    .orderBy(asc(ledgerDeferrals.id))
                    .all()
                    .map(row => [row.item.id, row]),
            );
            const nextDay = new Date(until.getFullYear(), until.getMonth(), until.getDate() + 1);
            return [...latest.values()]
                .filter(
                    ({ deferral }) =>
                        deferral.actions.length > 0 &&
                        deferral.until < nextDay &&
                        (deferral.doneAt == null || deferral.result === 'done'),
                )
                .map(row => row.item);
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
                    actions: ledgerDeferrals.actions,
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
