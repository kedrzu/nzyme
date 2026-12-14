import type { SQL } from 'drizzle-orm';
import {
    and,
    asc,
    count,
    desc,
    eq,
    gte,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    max,
    min,
    ne,
    or,
    sql,
} from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

import { defineService } from '@nzyme/ioc/Service.js';
import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { assert } from '@nzyme/utils/assert.js';
import { assertNever } from '@nzyme/utils/assertNever.js';

import { LedgerDatabase } from './LedgerDatabase.js';
import type { LedgerItem, LedgerOutcome, NewLedgerItem } from './ledgerSchema.js';
import { ledgerItemMatters, ledgerItems } from './ledgerSchema.js';

/**
 * The state an item is listed by: `new` until processed; `untold` once processed but not yet brought up with the
 * person; `triage` while a mail awaits the person's decision.
 */
export type LedgerItemState = 'new' | 'untold' | 'triage';

/** Which items {@link LedgerItemsShape.list} lists, all conditions together, and at most how many. */
export interface LedgerItemFilter {
    state?: LedgerItemState;
    /** A source's name, or `agent`. */
    source?: string;
    /** A place's id or its readable name, with or without the leading `#`. */
    place?: string;
    /** Items by this author, as the ledger names them (`me` for the person on WhatsApp). */
    author?: string;
    /** Items that happened at or after this time. */
    since?: Date;
    /** Items linked to this matter. */
    matter?: string;
    /** Items processed with this outcome. */
    outcome?: LedgerOutcome;
    /** Items whose title, place name or author contains every word of it, case aside (ASCII letters only). */
    search?: string;
    limit: number;
}

/** The items a stretch mark takes in: the source, place and author it names. */
export type LedgerStretch = Pick<LedgerItemFilter, 'source' | 'place' | 'author'>;

/** The stretch {@link LedgerItemsShape.markStretchProcessed} marks, and the item read last in it. */
export interface LedgerStretchThrough extends LedgerStretch {
    through: LedgerItem;
}

/** A source's place and how many of its items are in each state. */
export interface LedgerPlaceStatus {
    source: string;
    place: string;
    placeName: string;
    new: number;
    untold: number;
    triage: number;
}

/** What processing items led to, and whether they are told too because there is nothing to bring up. */
export interface LedgerProcessingResult {
    outcome: LedgerOutcome;
    outcomeLink: string | null;
    told: boolean;
    at: Date;
}

/** Where the newest stored item of a place is looked for: the place's top level (`thread: null`) or one thread. */
export interface LedgerPlaceThread {
    source: string;
    place: string;
    thread: string | null;
}

/** What {@link LedgerItemsShape.record} returns: the item, and whether this call stored it. */
export interface LedgerRecordResult {
    /** The item stored, or the one already stored under its source id. */
    item: LedgerItem;
    /** Whether the item was stored now; `false` when it was there already. */
    created: boolean;
}

/** What {@link LedgerItemsShape.list} returns: the items listed, and how many match in all. */
export interface LedgerListResult {
    /** The items matching the filter, oldest first, at most its limit. */
    items: LedgerItem[];
    /** How many items match the filter, the limit aside. */
    total: number;
}

/** What {@link LedgerItemsShape.get} returns: an item and the matters it is linked to. */
export interface LedgerGetResult {
    item: LedgerItem;
    /** The matters linked to the item, in the order they were linked. */
    matters: string[];
}

/** What {@link LedgerItemsShape.link} links: the items, the matter, and when. */
export interface LedgerLinkParams {
    /** The ids of the items to link. */
    ids: number[];
    /** The matter they are linked to. */
    matter: string;
    /** When they were linked. */
    at: Date;
}

/** The ledger's items: what the sources store, and what the commands list and mark. */
export interface LedgerItemsShape {
    /** Stores items, skipping those already stored (same source and source id), all or none. Returns how many were new. */
    insert(items: NewLedgerItem[]): number;
    /** Stores one item, or finds the one already stored under its source id. */
    record(item: NewLedgerItem): LedgerRecordResult;
    /** The source ids of the list already stored under the source. */
    findStoredSourceIds(source: string, sourceIds: string[]): Set<string>;
    /** When the newest stored item of a source happened, wherever it is; `null` when it has none. */
    findNewestSourceTime(source: string): Date | null;
    /** When the newest stored item of a place, or of one thread in it, happened; `null` when nothing is stored there. */
    findNewestPlaceTime(where: LedgerPlaceThread): Date | null;
    /** When the first item of a source still stored was synced: when its first sync ran. `null` when it has none. */
    findFirstSyncTime(source: string): Date | null;
    /** Points stored items of the source at a new link, by source id. Returns how many items changed. */
    updateLinks(source: string, links: ReadonlyMap<string, string>): number;
    /** The items matching the filter, oldest first, and how many match in all. */
    list(filter: LedgerItemFilter): LedgerListResult;
    /**
     * Counts per source and place, of places with anything new, untold or in triage; one row per source for the
     * sources counted whole, its place empty.
     */
    countStatus(countedWhole: readonly string[]): LedgerPlaceStatus[];
    /** One item with the matters it is linked to, or `null` when no item has that id. */
    get(id: number): LedgerGetResult | null;
    /** The ids of the list that name no item. */
    findMissingIds(ids: number[]): number[];
    /**
     * Marks items processed with what they led to, replacing an earlier outcome. Without `told` they are untold again:
     * an item processed again, judged anew once a matter changed, has something new to bring up.
     */
    markProcessed(ids: number[], result: LedgerProcessingResult): void;
    /** Whether the item is one the stretch takes in; a thread reply never is. */
    isInStretch(stretch: LedgerStretch, id: number): boolean;
    /**
     * Marks processed the new items the stretch takes in, from the oldest up to and including `through` in the order
     * `list` prints them. Thread replies stay new, and items already processed keep their outcome. Returns how many
     * were marked.
     */
    markStretchProcessed(stretch: LedgerStretchThrough, result: LedgerProcessingResult): number;
    /**
     * Marks processed the items of a source still new, by source id; items already processed keep their outcome, and
     * ids not stored are passed over. Returns how many were marked.
     */
    markNewSourceItemsProcessed(source: string, sourceIds: string[], result: LedgerProcessingResult): number;
    /** The source ids of the source's items still new, oldest first. */
    findNewSourceIds(source: string): string[];
    /** Marks items brought up with the person. */
    markTold(ids: number[], at: Date): void;
    /** Links items to a matter; a link that exists already stays as it is. */
    link(params: LedgerLinkParams): void;
    /** Removes the items' links to a matter, made by mistake. Returns how many links there were. */
    unlink(ids: number[], matter: string): number;
}

/** Rows per statement, well under SQLite's limit of bound variables. */
const CHUNK_SIZE = 500;

/** The items of the ledger at `LedgerDatabasePath`. */
export const LedgerItems = defineService({
    name: 'LedgerItems',
    deps: { db: LedgerDatabase },
    setup({ db }): LedgerItemsShape {
        return {
            insert,
            record,
            findStoredSourceIds,
            findNewestSourceTime,
            findNewestPlaceTime,
            findFirstSyncTime,
            updateLinks,
            list,
            countStatus,
            get,
            findMissingIds,
            markProcessed,
            isInStretch,
            markStretchProcessed,
            markNewSourceItemsProcessed,
            findNewSourceIds,
            markTold,
            link,
            unlink,
        };

        function insert(items: NewLedgerItem[]) {
            return db.transaction(tx => {
                let inserted = 0;
                for (const chunk of splitIntoChunks(items, CHUNK_SIZE)) {
                    const rows = tx
                        .insert(ledgerItems)
                        .values(chunk)
                        .onConflictDoNothing()
                        .returning({ id: ledgerItems.id })
                        .all();
                    inserted += rows.length;
                }
                return inserted;
            });
        }

        function record(item: NewLedgerItem) {
            const created = db.insert(ledgerItems).values(item).onConflictDoNothing().returning().get();
            if (created) {
                return { item: created, created: true };
            }

            const existing = db
                .select()
                .from(ledgerItems)
                .where(and(eq(ledgerItems.source, item.source), eq(ledgerItems.sourceId, item.sourceId)))
                .get();
            assert(existing, 'an item that conflicted on its source id is stored');
            return { item: existing, created: false };
        }

        function findStoredSourceIds(source: string, sourceIds: string[]) {
            const stored = new Set<string>();
            for (const chunk of splitIntoChunks(sourceIds, CHUNK_SIZE)) {
                const rows = db
                    .select({ sourceId: ledgerItems.sourceId })
                    .from(ledgerItems)
                    .where(and(eq(ledgerItems.source, source), inArray(ledgerItems.sourceId, chunk)))
                    .all();
                for (const row of rows) {
                    stored.add(row.sourceId);
                }
            }
            return stored;
        }

        function findNewestSourceTime(source: string) {
            const row = db
                .select({ newest: max(ledgerItems.happenedAt) })
                .from(ledgerItems)
                .where(eq(ledgerItems.source, source))
                .get();
            return row?.newest ?? null;
        }

        function findNewestPlaceTime(where: LedgerPlaceThread) {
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

        function findFirstSyncTime(source: string) {
            const row = db
                .select({ first: min(ledgerItems.syncedAt) })
                .from(ledgerItems)
                .where(eq(ledgerItems.source, source))
                .get();
            return row?.first ?? null;
        }

        function updateLinks(source: string, links: ReadonlyMap<string, string>) {
            return db.transaction(tx => {
                let updated = 0;
                for (const [sourceId, newLink] of links) {
                    const rows = tx
                        .update(ledgerItems)
                        .set({ link: newLink })
                        .where(
                            and(
                                eq(ledgerItems.source, source),
                                eq(ledgerItems.sourceId, sourceId),
                                or(isNull(ledgerItems.link), ne(ledgerItems.link, newLink)),
                            ),
                        )
                        .returning({ id: ledgerItems.id })
                        .all();
                    updated += rows.length;
                }
                return updated;
            });
        }

        function list(filter: LedgerItemFilter) {
            const where = and(...itemConditions(filter));
            const total = db.select({ total: count() }).from(ledgerItems).where(where).get()?.total ?? 0;
            const items = db
                .select()
                .from(ledgerItems)
                .where(where)
                .orderBy(asc(ledgerItems.happenedAt), asc(ledgerItems.id))
                .limit(filter.limit)
                .all();
            return { items, total };
        }

        function countStatus(countedWhole: readonly string[]) {
            const isNew = stateCondition('new');
            const isUntold = stateCondition('untold');
            const isTriage = stateCondition('triage');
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

        function get(id: number) {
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

        function findMissingIds(ids: number[]) {
            const found = new Set(
                db
                    .select({ id: ledgerItems.id })
                    .from(ledgerItems)
                    .where(inArray(ledgerItems.id, ids))
                    .all()
                    .map(row => row.id),
            );
            return ids.filter(id => !found.has(id));
        }

        function markProcessed(ids: number[], result: LedgerProcessingResult) {
            db.update(ledgerItems)
                .set({ ...processedValues(result), toldAt: result.told ? result.at : null })
                .where(inArray(ledgerItems.id, ids))
                .run();
        }

        function isInStretch(stretch: LedgerStretch, id: number) {
            const row = db
                .select({ id: ledgerItems.id })
                .from(ledgerItems)
                .where(and(...stretchConditions(stretch), eq(ledgerItems.id, id)))
                .get();
            return row !== undefined;
        }

        function markStretchProcessed(filter: LedgerStretchThrough, result: LedgerProcessingResult) {
            const { through, ...stretch } = filter;
            const upToThrough = or(
                lt(ledgerItems.happenedAt, through.happenedAt),
                and(eq(ledgerItems.happenedAt, through.happenedAt), lte(ledgerItems.id, through.id)),
            );
            return db
                .update(ledgerItems)
                .set(processedValues(result))
                .where(and(...stretchConditions(stretch), stateCondition('new'), upToThrough))
                .returning({ id: ledgerItems.id })
                .all().length;
        }

        function markNewSourceItemsProcessed(source: string, sourceIds: string[], result: LedgerProcessingResult) {
            return db.transaction(tx => {
                let marked = 0;
                for (const chunk of splitIntoChunks(sourceIds, CHUNK_SIZE)) {
                    marked += tx
                        .update(ledgerItems)
                        .set(processedValues(result))
                        .where(
                            and(
                                eq(ledgerItems.source, source),
                                inArray(ledgerItems.sourceId, chunk),
                                stateCondition('new'),
                            ),
                        )
                        .returning({ id: ledgerItems.id })
                        .all().length;
                }
                return marked;
            });
        }

        function findNewSourceIds(source: string) {
            return db
                .select({ sourceId: ledgerItems.sourceId })
                .from(ledgerItems)
                .where(and(eq(ledgerItems.source, source), stateCondition('new')))
                .orderBy(asc(ledgerItems.happenedAt), asc(ledgerItems.id))
                .all()
                .map(row => row.sourceId);
        }

        function markTold(ids: number[], at: Date) {
            db.update(ledgerItems).set({ toldAt: at }).where(inArray(ledgerItems.id, ids)).run();
        }

        function link({ ids, matter, at }: LedgerLinkParams) {
            db.insert(ledgerItemMatters)
                .values(ids.map(itemId => ({ itemId, matter, linkedAt: at })))
                .onConflictDoNothing()
                .run();
        }

        function unlink(ids: number[], matter: string) {
            return db
                .delete(ledgerItemMatters)
                .where(and(inArray(ledgerItemMatters.itemId, ids), eq(ledgerItemMatters.matter, matter)))
                .returning({ itemId: ledgerItemMatters.itemId })
                .all().length;
        }

        /** The conditions an item matching the filter meets, `limit` aside. */
        function itemConditions(filter: Omit<LedgerItemFilter, 'limit'>): SQL[] {
            const conditions: (SQL | undefined)[] = [];

            if (filter.state) {
                conditions.push(stateCondition(filter.state));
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

        /** The conditions an item a stretch mark takes in meets: the filter's, and not a thread reply. */
        function stretchConditions(stretch: LedgerStretch): SQL[] {
            return [...itemConditions(stretch), isNull(ledgerItems.thread)];
        }
    },
});

/** The condition an item in the state meets. */
function stateCondition(state: LedgerItemState): SQL | undefined {
    switch (state) {
        case 'new':
            return isNull(ledgerItems.processedAt);
        case 'untold':
            return and(isNotNull(ledgerItems.processedAt), isNull(ledgerItems.toldAt));
        case 'triage':
            return eq(ledgerItems.outcome, 'triage');
        default:
            return assertNever(state);
    }
}

/** The columns marking items processed with the result; `toldAt` only when they are told too. */
function processedValues(result: LedgerProcessingResult) {
    return {
        processedAt: result.at,
        outcome: result.outcome,
        outcomeLink: result.outcomeLink,
        ...(result.told ? { toldAt: result.at } : {}),
    };
}

/** A `sum` counting the rows the condition holds for. */
function countWhere(condition: SQL | undefined) {
    return sql<number>`sum(case when ${condition} then 1 else 0 end)`.mapWith(Number);
}

/** `LIKE` with a backslash escaping `%` and `_`, so a searched word matches only itself. */
function likeEscaped(column: SQLiteColumn, pattern: string): SQL {
    return sql`${column} like ${pattern} escape '\\'`;
}
