import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { defineInterface } from '@nzyme/ioc/Interface.js';
import { defineService } from '@nzyme/ioc/Service.js';

/**
 * The ledger file's path: one per person, shared by all their checkouts. The consumer binds it once in its root
 * container, `container.set(LedgerDatabasePath, path)`; a test binds a temp file.
 */
export const LedgerDatabasePath = defineInterface<string>({ name: 'LedgerDatabasePath' });

/**
 * The ledger at {@link LedgerDatabasePath}, opened on first use: the file and its folder are created when missing, and
 * every migration the file has not had is applied, so its owner never runs a setup step for it. Queries go through the
 * select/insert builders: the client has no schema, so no relational query API. Its SQLite client is `$client`.
 */
export const LedgerDatabase = defineService({
    name: 'LedgerDatabase',
    deps: { path: LedgerDatabasePath },
    setup({ path }) {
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
    },
});
