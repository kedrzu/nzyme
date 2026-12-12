import { and, eq } from 'drizzle-orm';

import { defineService } from '@nzyme/ioc/Service.js';

import { LedgerDatabase } from './LedgerDatabase.js';
import { ledgerSyncState } from './ledgerSchema.js';

/** What {@link LedgerCursorsShape.write} stores: a source's value under a key, and when it was written. */
export interface LedgerCursorWriteParams {
    /** The source's name. */
    source: string;
    /** The key the value is stored under, within the source. */
    key: string;
    /** The value to store. */
    value: string;
    /** When the value was written. */
    at: Date;
}

/**
 * Where each source's sync goes on from: values a source stores under its own name and a key (a `historyId`, a page
 * cursor), written only once everything they cover is stored.
 */
export interface LedgerCursorsShape {
    /** The value the source stored under the key, or `null` when it has none yet. */
    read(source: string, key: string): string | null;
    /** Stores the value, replacing what was there. */
    write(params: LedgerCursorWriteParams): void;
    /** Forgets the value, once there is nothing left to go on from. */
    delete(source: string, key: string): void;
}

/** The sources' cursors in the ledger's `sync_state`. */
export const LedgerCursors = defineService({
    name: 'LedgerCursors',
    deps: { db: LedgerDatabase },
    setup({ db }): LedgerCursorsShape {
        return { read, write, delete: remove };

        function read(source: string, key: string) {
            const row = db
                .select({ value: ledgerSyncState.value })
                .from(ledgerSyncState)
                .where(and(eq(ledgerSyncState.source, source), eq(ledgerSyncState.key, key)))
                .get();
            return row?.value ?? null;
        }

        function write({ source, key, value, at }: LedgerCursorWriteParams) {
            db.insert(ledgerSyncState)
                .values({ source, key, value, updatedAt: at })
                .onConflictDoUpdate({
                    target: [ledgerSyncState.source, ledgerSyncState.key],
                    set: { value, updatedAt: at },
                })
                .run();
        }

        function remove(source: string, key: string) {
            db.delete(ledgerSyncState)
                .where(and(eq(ledgerSyncState.source, source), eq(ledgerSyncState.key, key)))
                .run();
        }
    },
});
