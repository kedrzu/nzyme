import { Database } from 'bun:sqlite';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';

import { defineLedgerCommands } from './defineLedgerCommands.js';
import { LedgerDatabase, LedgerDatabasePath } from './LedgerDatabase.js';

/** A ledger made by OpenSpace's own ledger code before it moved here: items of every source, matters, cursors. */
const FIXTURE = join(import.meta.dir, '__fixtures__', 'ledger-before-assistant.sqlite');
const TABLES = ['items', 'item_matters', 'sync_state'];
const MIGRATIONS = '__drizzle_migrations';

/** The part of a drizzle migrations folder's `meta/_journal.json` this test edits. */
interface MigrationJournal {
    entries: unknown[];
}

let dir: string;
let path: string;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-open-'));
    path = join(dir, 'ledger.sqlite');
    copyFileSync(FIXTURE, path);
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

test('a ledger made before the move keeps every row, and only the migrations since are applied', () => {
    // A table the consumer keeps in the same file, which no migration may touch.
    const consumer = new Database(path);
    consumer.run('create table consumer_deferrals (id integer primary key, item_id integer not null, done_at integer)');
    consumer.run('create unique index consumer_deferrals_open on consumer_deferrals (item_id) where done_at is null');
    consumer.run('insert into consumer_deferrals (item_id) values (1), (2)');
    consumer.close();
    const tables = [...TABLES, 'consumer_deferrals'];
    const before = readTables(tables);
    expect(tables.map(table => before[table]?.length)).toEqual([8, 3, 3, 2]);

    openLedger().close();

    expect(readTables(tables)).toEqual(before);
    expect(readTables([MIGRATIONS])[MIGRATIONS]).toHaveLength(4);
});

test('deferrals added to an existing ledger hold one open per item and go with their item', () => {
    const client = openLedger();
    const defer = 'insert into deferrals (item_id, until, created_at, done_at) values (1, 1, 1, ?)';
    client.run(defer, [null]);
    expect(() => client.run(defer, [null])).toThrow('UNIQUE constraint failed');
    client.run(defer, [2]);

    client.run('delete from items where id = 1');
    client.close();
    expect(readTables(['deferrals'])).toEqual({ deferrals: [] });
});

test('deferrals from before they had actions keep every row, and expire for review', async () => {
    // The ledger as the version before `0003_deferral_actions` left it, made by its own migrations.
    const migrations = join(dir, 'migrations');
    cpSync(join(import.meta.dir, '..', '..', 'migrations', 'ledger'), migrations, { recursive: true });
    const journalPath = join(migrations, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as MigrationJournal;
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 3) }));
    const old = new Database(path);
    migrate(drizzle({ client: old }), { migrationsFolder: migrations });
    old.run(
        `insert into deferrals (item_id, until, note, created_at, done_at, result)
        values (1, 1, 'answered?', 1, null, null), (2, 1, null, 1, null, null), (3, 1, null, 1, 2, 'trash')`,
    );
    old.close();
    const before = readTables(['deferrals', ...TABLES]);

    openLedger().close();
    expect(readTables(['deferrals', ...TABLES])).toEqual({
        ...before,
        deferrals: before['deferrals']!.map(row => ({ ...(row as object), actions: '[]' })),
    });

    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, path);
    const { stdout } = await runCommands({
        commands: defineLedgerCommands({ sources: [] }),
        args: ['ledger', 'expire'],
        container,
    });
    expect(stdout.split('\n').map(line => line.split('\t').slice(0, 3))).toEqual([
        ['1', 'review', 'review'],
        ['2', 'review', 'review'],
        [''],
    ]);
});

/** Opens this test's ledger as a command does, its migrations applied. */
function openLedger() {
    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, path);
    return container.resolve(LedgerDatabase).$client;
}

function readTables(tables: string[]) {
    const client = new Database(path, { readonly: true });
    const rows = Object.fromEntries(tables.map(table => [table, client.query(`select * from ${table}`).all()]));
    client.close();
    return rows;
}
