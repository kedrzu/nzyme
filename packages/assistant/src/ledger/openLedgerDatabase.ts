import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

/**
 * A ledger opened on its file, its SQLite client at `$client`. Queries go through the select/insert builders: the
 * client has no schema, so no relational query API.
 */
export type LedgerDb = BunSQLiteDatabase & { $client: Database };

/**
 * Opens the ledger at `path`, creating the file and its folder when missing and applying the migrations it has not
 * had yet, so its owner never runs a setup step for it.
 */
export function openLedgerDatabase(path: string): LedgerDb {
    mkdirSync(dirname(path), { recursive: true });

    const client = new Database(path, { create: true, strict: true });
    // A scheduled sync and a session's sync may overlap: WAL lets one read while the other writes, and a writer
    // waits for the other instead of failing.
    client.run('PRAGMA journal_mode = WAL');
    client.run('PRAGMA busy_timeout = 10000');
    client.run('PRAGMA foreign_keys = ON');

    const db = drizzle({ client });
    // The package's `migrations/ledger`: two levels above this file both in `src/ledger/` (run from sources) and in
    // `dist/ledger/` (installed from npm, where `files` ships it).
    migrate(db, { migrationsFolder: join(import.meta.dir, '..', '..', 'migrations', 'ledger') });
    return db;
}
