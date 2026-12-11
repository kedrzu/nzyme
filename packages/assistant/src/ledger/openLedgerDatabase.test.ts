import { Database } from 'bun:sqlite';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { openLedgerDatabase } from './openLedgerDatabase.js';

/** A ledger made by OpenSpace's own ledger code before it moved here: items of every source, matters, cursors. */
const FIXTURE = join(import.meta.dir, '__fixtures__', 'ledger-before-assistant.sqlite');
const TABLES = ['items', 'item_matters', 'sync_state', '__drizzle_migrations'];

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

function readTables() {
    const client = new Database(path, { readonly: true });
    const rows = Object.fromEntries(TABLES.map(table => [table, client.query(`select * from ${table}`).all()]));
    client.close();
    return rows;
}

test('a ledger made before the move opens with no migration applied and every row as it was', () => {
    const before = readTables();
    expect(TABLES.map(table => before[table]?.length)).toEqual([8, 3, 3, 2]);

    openLedgerDatabase(path).$client.close();

    expect(readTables()).toEqual(before);
});

test('a new ledger gets every migration', () => {
    const fresh = join(dir, 'nested', 'fresh.sqlite');

    openLedgerDatabase(fresh).$client.close();

    const client = new Database(fresh, { readonly: true });
    expect(client.query('select created_at from __drizzle_migrations order by id').values()).toEqual([
        [1796973802824],
        [1796974813906],
    ]);
    client.close();
});
