import { isNull } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * What processing an item led to: a `task`, a `comment` on one, an `archived` mail, `nothing` to do, `triage`, a
 * mail awaiting the person's decision, `handled`: mail taken in as processed by a Gmail source's first sync,
 * because it carried the source's `handledLabel` (work done before the ledger existed), or `filtered`: mail a
 * Gmail source marked processed and told because it carried the source's `skipLabel`, which the person's own
 * Gmail filters put on mail the agent need not read. Only the source gives `filtered`.
 */
export const LEDGER_OUTCOMES = ['task', 'comment', 'archived', 'nothing', 'triage', 'handled', 'filtered'] as const;
export type LedgerOutcome = (typeof LEDGER_OUTCOMES)[number];

/**
 * One thing that reached the person, or that the agent did. It identifies and finds the item in its source and keeps
 * the first line of it as its title, which is what makes the ledger searchable by words; the rest of the content stays
 * in the source, where the agent reads it.
 *
 * After changing this file, generate its migration from the repo root with drizzle-kit 0.31.11, installed with
 * drizzle-orm 0.45.4 in a scratch folder (drizzle-kit needs drizzle-orm beside it, and is not a dependency here):
 * `<scratch>/node_modules/.bin/drizzle-kit generate --dialect sqlite
 * --schema ./packages/assistant/src/ledger/ledgerSchema.ts --out ./packages/assistant/migrations/ledger --name <change>`,
 * from nzyme's root. A ledger applies the new migrations when it next opens.
 */
export const ledgerItems = sqliteTable(
    'items',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        /** The name of the source it came from (`gmail`, `slack`…), or `agent` for what the agent did itself. */
        source: text('source').notNull(),
        /** The item's id in its source, unique per source: a second sync of the same message is ignored. */
        sourceId: text('source_id').notNull(),
        /** Where it happened, as the source names it: a channel or chat id, a mail thread, an issue. */
        place: text('place').notNull(),
        /** The place as a person reads it: `#general`, `@Anna Kowalska`. */
        placeName: text('place_name').notNull(),
        /** The thread inside the place, when the item is a reply (a Slack thread's ts). */
        thread: text('thread'),
        author: text('author'),
        /**
         * A mail's subject, or the first line of a message or comment, shortened to 100 characters: for a short chat
         * message that is all of it. Kept even after the message is deleted at its source.
         */
        title: text('title').notNull(),
        link: text('link'),
        happenedAt: integer('happened_at', { mode: 'timestamp_ms' }).notNull(),
        syncedAt: integer('synced_at', { mode: 'timestamp_ms' }).notNull(),
        /** When the agent finished acting on it; `null` means new. */
        processedAt: integer('processed_at', { mode: 'timestamp_ms' }),
        outcome: text('outcome', { enum: LEDGER_OUTCOMES }),
        /** The issue, task or comment the item led to. */
        outcomeLink: text('outcome_link'),
        /** When the agent brought it up with the person; only that counts as told. */
        toldAt: integer('told_at', { mode: 'timestamp_ms' }),
    },
    table => [
        uniqueIndex('items_source_id').on(table.source, table.sourceId),
        // Where each place's sync goes on from: its newest item.
        index('items_place').on(table.source, table.place, table.thread, table.happenedAt),
        index('items_state').on(table.processedAt, table.toldAt),
    ],
);

/** An item belongs to the matters (documents, by URL) it was linked to while processing. */
export const ledgerItemMatters = sqliteTable(
    'item_matters',
    {
        itemId: integer('item_id')
            .notNull()
            .references(() => ledgerItems.id, { onDelete: 'cascade' }),
        matter: text('matter').notNull(),
        linkedAt: integer('linked_at', { mode: 'timestamp_ms' }).notNull(),
    },
    table => [primaryKey({ columns: [table.itemId, table.matter] }), index('item_matters_matter').on(table.matter)],
);

export type LedgerItem = typeof ledgerItems.$inferSelect;
export type NewLedgerItem = typeof ledgerItems.$inferInsert;

/**
 * Where a source's sync goes on from, for the sources whose rows cannot say it (Gmail's `historyId`, a cursor), keyed
 * by the source's name. Written only once a sync has stored everything it read.
 */
export const ledgerSyncState = sqliteTable(
    'sync_state',
    {
        source: text('source').notNull(),
        key: text('key').notNull(),
        value: text('value').notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    table => [primaryKey({ columns: [table.source, table.key] })],
);

/**
 * One thing done with a deferred item on its day, as `defer --then` takes it (`label:Old`). The ledger keeps it and does
 * not interpret it: the deferral handler of the item's source knows what it does.
 */
export interface LedgerDeferralAction {
    name: string;
    /** What followed the first `:`; `null` without one. */
    argument: string | null;
}

/**
 * An item put off until a day, and what became of it then. An item has at most one open deferral (`doneAt` null);
 * deferring it again replaces that one, and the closed ones stay as its history.
 */
export const ledgerDeferrals = sqliteTable(
    'deferrals',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        itemId: integer('item_id')
            .notNull()
            .references(() => ledgerItems.id, { onDelete: 'cascade' }),
        /** From when `ledger expire` deals with it. */
        until: integer('until', { mode: 'timestamp_ms' }).notNull(),
        /** What to look at when it comes back. */
        note: text('note'),
        /** What is done on that day, in order; none means the item goes back to the queue. Read and written whole. */
        actions: text('actions', { mode: 'json' }).$type<readonly LedgerDeferralAction[]>().notNull().default([]),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        /** When it was dealt with; `null` means open. */
        doneAt: integer('done_at', { mode: 'timestamp_ms' }),
        /**
         * What became of it: `done` (its actions were done), `review` (the item went back to the queue) or `gone`
         * (nothing was left to act on). Rows closed before the actions were stored may name an action instead.
         */
        result: text('result'),
    },
    table => [
        uniqueIndex('deferrals_open').on(table.itemId).where(isNull(table.doneAt)),
        // What has expired: `until` up to a time, among the open ones.
        index('deferrals_until').on(table.doneAt, table.until),
    ],
);
