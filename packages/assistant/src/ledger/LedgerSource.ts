import type { Container } from '@nzyme/ioc/Container.js';

import type { LedgerDb } from './openLedgerDatabase.js';

/**
 * Something `ledger sync` brings items in from: a mailbox, a chat app, a task tracker. Its `name` is what its items'
 * `source` and its `sync_state` rows carry, so two sources of one kind (two Gmail accounts) take two names. A
 * consumer defines its own sources the same way the built-in Gmail and WhatsApp ones are defined.
 */
export interface LedgerSource {
    /** Stored on every item and cursor of the source; never `agent`, which `note` uses. */
    readonly name: string;
    /** Whether `status` counts the source in one row rather than per place: its places are too many to list. */
    readonly countedWhole?: boolean;
    /**
     * Stores what is new since the last sync and reports it. A thrown error is reported as the source's one failure
     * line (the first line of its message), and the other sources still sync.
     */
    sync(context: LedgerSyncContext): Promise<LedgerSyncReport>;
}

/** What a source's sync gets to work with. */
export interface LedgerSyncContext {
    db: LedgerDb;
    /** When the sync started: what `syncedAt` and cursors record. */
    now: Date;
    /** The command's container, to resolve the source's sign-in or key. */
    container: Container;
    /** The CLI's binary, for a sign-in command named in an error. */
    binaryName: string;
}

/** What a source's sync reports, each line printed after the source's name. */
export interface LedgerSyncReport {
    /** What was brought in: `12 new items from 3 chats`. */
    lines: string[];
    /**
     * What could not be read and is missed until something changes: a chat not found, history the service no longer
     * keeps (a cursor older than its retention). Printed as `<name>: NOT SYNCED: <gap>`, after the lines.
     */
    gaps?: string[];
}
