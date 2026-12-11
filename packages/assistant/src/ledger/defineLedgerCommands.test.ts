import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

import { defineLedgerCommands } from './defineLedgerCommands.js';
import type { NewLedgerItem } from './ledgerSchema.js';
import type { LedgerSource } from './LedgerSource.js';
import { defineLedgerSource } from './LedgerSource.js';
import { openLedgerDatabase } from './openLedgerDatabase.js';
import { insertLedgerItems } from './store/insertLedgerItems.js';

const CLI = join(import.meta.dir, '__fixtures__', 'ledgerTestCli.ts');

let dir: string;
let path: string;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-cli-'));
    path = join(dir, 'ledger.sqlite');
    insertLedgerItems(openLedgerDatabase(path), [
        slackItem(1, '#sigma-openloop', 'The amendment is ready'),
        slackItem(2, '#sigma-openloop', 'Reviewing it'),
        slackItem(3, '#general', 'Lunch at noon'),
    ]);
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

function slackItem(n: number, placeName: string, title: string): NewLedgerItem {
    const place = placeName === '#general' ? 'C0GENERAL' : 'C0PENLOOP';
    return {
        source: 'slack',
        sourceId: `${place}/170000000${n}.000100`,
        place,
        placeName,
        author: 'Anna Kowalska',
        title,
        link: `https://sigma-health.slack.com/archives/${place}/p170000000${n}000100`,
        happenedAt: new Date(Date.UTC(2026, 11, 10, 9, n)),
        syncedAt: new Date(Date.UTC(2026, 11, 11)),
    };
}

async function ledger(...args: string[]) {
    const process = Bun.spawn(['bun', '--conditions=source', CLI, 'ledger', ...args], {
        env: { ...Bun.env, LEDGER_TEST_DATABASE: path },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
        process.exited,
    ]);
    return { stdout, stderr, exitCode };
}

/** The ids of the listed items, in printed order. */
function ids(stdout: string) {
    return stdout
        .split('\n')
        .filter(line => /^\d+\t/.test(line))
        .map(line => Number(line.split('\t')[0]));
}

test('list prints one line per item, oldest first, and says how many more there are', async () => {
    const result = await ledger('list', '--new', '--place', 'sigma-openloop', '--limit', '1');

    expect(result.exitCode).toBe(0);
    const [line, more] = result.stdout.split('\n');
    expect(line?.split('\t')).toEqual([
        '1',
        'slack',
        '#sigma-openloop',
        'C0PENLOOP',
        'Anna Kowalska',
        expect.stringMatching(/^2026-12-10 \d\d:01$/),
        'The amendment is ready',
        'https://sigma-health.slack.com/archives/C0PENLOOP/p1700000001000100',
        '',
        '',
    ]);
    expect(more).toBe('… and 1 more (raise --limit or narrow the filter)');
});

test('a marked item leaves the new list and waits untold until it is told', async () => {
    expect((await ledger('mark', '1', '--outcome', 'task', '--link', 'https://linear.app/x/OPS-1')).exitCode).toBe(0);
    expect((await ledger('mark', '3', '--outcome', 'nothing', '--told')).exitCode).toBe(0);

    expect(ids((await ledger('list', '--new')).stdout)).toEqual([2]);
    expect(ids((await ledger('list', '--untold')).stdout)).toEqual([1]);

    await ledger('told', '1');
    expect((await ledger('list', '--untold')).stdout).toBe('No items.\n');
    expect((await ledger('show', '1')).stdout).toContain('outcome link: https://linear.app/x/OPS-1\n');
});

test('marking with an id that names no item changes nothing', async () => {
    const result = await ledger('mark', '1', '99', '--outcome', 'nothing');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('No item with id: 99. Nothing was changed.\n');
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3]);
});

test('an item and the note of what the agent did about it list with the same outcome link', async () => {
    const issue = 'https://linear.app/x/issue/OPS-7';
    await ledger('mark', '1', '--outcome', 'task', '--link', issue);
    await ledger('note', 'Created OPS-7 Review the amendment', '--outcome', 'task', '--link', issue);

    const lines = (await ledger('list', '--untold')).stdout.trim().split('\n');

    expect(lines.map(line => line.split('\t').slice(-2))).toEqual([
        ['task', issue],
        ['task', issue],
    ]);
});

test("the agent's own action is recorded once, processed and untold", async () => {
    const link = 'https://linear.app/x/issue/OPS-7';
    const first = await ledger('note', 'Created OPS-7 Review the amendment', '--outcome', 'task', '--link', link);
    const again = await ledger('note', 'Created OPS-7 Review the amendment', '--outcome', 'task', '--link', link);

    expect(ids(first.stdout)).toEqual([4]);
    expect(again.stdout).toStartWith('Already recorded: 4\t');
    expect(ids((await ledger('list', '--untold')).stdout)).toEqual([4]);
});

test('items linked to a matter are listed by it', async () => {
    const matter = 'https://healed.getoutline.com/doc/openloop-amendment';
    await ledger('link', '1', '2', '--matter', matter);

    expect(ids((await ledger('list', '--matter', matter)).stdout)).toEqual([1, 2]);
    expect((await ledger('show', '2')).stdout).toContain(`matters: ${matter}\n`);
});

test("a wrong link to a matter is removed, leaving the item's other links", async () => {
    const wrong = 'https://healed.getoutline.com/doc/medica-pilot';
    const right = 'https://healed.getoutline.com/doc/openloop-amendment';
    await ledger('link', '1', '2', '--matter', wrong);
    await ledger('link', '1', '--matter', right);

    const result = await ledger('unlink', '1', '3', '--matter', wrong);

    expect(result.stdout).toBe(`Unlinked 1 of 2 from ${wrong}\n`);
    expect(ids((await ledger('list', '--matter', wrong)).stdout)).toEqual([2]);
    expect((await ledger('show', '1')).stdout).toContain(`matters: ${right}\n`);
});

test('status counts new and untold items per place', async () => {
    await ledger('mark', '2', '--outcome', 'comment');

    const result = await ledger('status');

    expect(result.stdout).toBe(
        'source\tplace\tid\tnew\tuntold\ttriage\n' +
            'slack\t#general\tC0GENERAL\t1\t0\t0\n' +
            'slack\t#sigma-openloop\tC0PENLOOP\t1\t1\t0\n' +
            'total\t\t\t2\t1\t0\n',
    );
});

test('status counts a source of many places, such as mail threads, in one row', async () => {
    insertLedgerItems(
        openLedgerDatabase(path),
        ['t1', 't2'].map(thread => ({
            source: 'gmail',
            sourceId: `m-${thread}`,
            place: thread,
            placeName: `Subject of ${thread}`,
            title: `Subject of ${thread}`,
            happenedAt: new Date(Date.UTC(2026, 11, 10)),
            syncedAt: new Date(Date.UTC(2026, 11, 11)),
        })),
    );

    const result = await ledger('status');

    expect(result.stdout.split('\n')[1]).toBe('gmail\t\t\t2\t0\t0');
});

test('a source that cannot sync is reported in one line, and the sync fails when it was the only one', async () => {
    const result = await ledger('sync', 'whatsapp');

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toStartWith('whatsapp: FAILED: ENOENT');
    expect(result.stdout.trim().split('\n')).toHaveLength(1);
});

test('a stretch of a place is marked at once, up to the item read last, keeping what was already processed', async () => {
    insertLedgerItems(openLedgerDatabase(path), [slackItem(4, '#sigma-openloop', 'Arrived after the read')]);
    await ledger('mark', '1', '--outcome', 'task', '--link', 'https://linear.app/x/OPS-1');

    const result = await ledger(
        'mark',
        '--place',
        'sigma-openloop',
        '--through',
        '2',
        '--outcome',
        'nothing',
        '--told',
    );

    expect(result.stdout).toBe('Marked 1 processed: nothing, told\n');
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([3, 4]);
    expect((await ledger('show', '1')).stdout).toContain('outcome: task\n');
});

test("the person's own messages are marked at once by their author", async () => {
    insertLedgerItems(
        openLedgerDatabase(path),
        [5, 6].map(n => ({ ...slackItem(n, '#general', 'On my way'), author: 'me', source: 'whatsapp' as const })),
    );

    expect(ids((await ledger('list', '--new', '--author', 'me')).stdout)).toEqual([4, 5]);
    await ledger('mark', '--author', 'me', '--source', 'whatsapp', '--through', '5', '--outcome', 'nothing', '--told');

    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3]);
});

test('a stretch leaves thread replies new: reading the channel did not show them', async () => {
    insertLedgerItems(openLedgerDatabase(path), [
        { ...slackItem(4, '#sigma-openloop', '@Michał can you check this?'), thread: '1700000001.000100' },
        slackItem(5, '#sigma-openloop', 'Deployed'),
    ]);

    const result = await ledger(
        'mark',
        '--place',
        'sigma-openloop',
        '--through',
        '5',
        '--outcome',
        'nothing',
        '--told',
    );

    expect(result.stdout).toBe('Marked 3 processed: nothing, told\n');
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([3, 4]);
});

test('a stretch refuses an item read last that it does not take in, and marks nothing', async () => {
    insertLedgerItems(openLedgerDatabase(path), [
        { ...slackItem(4, '#sigma-openloop', 'In a thread'), thread: '1700000001.000100' },
    ]);

    for (const args of [
        ['--place', 'sigma-openloop', '--through', '3'],
        ['--place', 'sigma-openloop', '--source', 'gmail', '--through', '2'],
        ['--place', 'sigma-openloop', '--author', 'me', '--through', '2'],
        ['--place', 'sigma-openloop', '--through', '4'],
    ]) {
        const result = await ledger('mark', ...args, '--outcome', 'nothing', '--told');

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('is not in this stretch');
    }
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3, 4]);
});

test('a stretch without the item read last marks nothing', async () => {
    const result = await ledger('mark', '--place', 'sigma-openloop', '--outcome', 'nothing');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Nothing was changed');
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3]);
});

test('items that led to nothing are found again by their outcome and by words of their title, place or author', async () => {
    await ledger('mark', '1', '2', '3', '--outcome', 'nothing', '--told');
    await ledger('mark', '2', '--outcome', 'comment', '--told');

    expect(ids((await ledger('list', '--outcome', 'nothing', '--search', 'AMENDMENT ready')).stdout)).toEqual([1]);
    expect(ids((await ledger('list', '--outcome', 'nothing', '--search', 'openloop')).stdout)).toEqual([1]);
    expect(ids((await ledger('list', '--search', 'kowalska')).stdout)).toEqual([1, 2, 3]);
    expect((await ledger('list', '--search', '100%')).stdout).toBe('No items.\n');
});

test('an item processed again, judged anew, waits untold even when it was told before', async () => {
    await ledger('mark', '1', '--outcome', 'nothing', '--told');

    await ledger('mark', '1', '--outcome', 'task', '--link', 'https://linear.app/x/OPS-9');

    expect(ids((await ledger('list', '--untold')).stdout)).toEqual([1]);
    expect((await ledger('show', '1')).stdout).toContain('outcome: task\n');
});

test('a source defined outside the package syncs with its own lines, gap and cursor, and lists by its name', async () => {
    const first = await ledger('sync', 'tasks');
    const second = await ledger('sync', 'tasks');

    expect([first.exitCode, first.stdout]).toEqual([
        0,
        'tasks: 1 new items from cursor 0\ntasks: NOT SYNCED: activity before the last 7 days is no longer kept\n',
    ]);
    expect(second.stdout).toBe('tasks: 1 new items from cursor 1\n');
    const listed = (await ledger('list', '--source', 'tasks')).stdout.trim().split('\n');
    const fields = listed.map(line => line.split('\t'));
    expect(fields.map(([, source, placeName, place, , , title]) => [source, placeName, place, title])).toEqual([
        ['tasks', 'Project 1', 'project-1', 'Task event 1'],
        ['tasks', 'Project 1', 'project-1', 'Task event 2'],
    ]);
});

test('a source that fails, or cannot resolve its key, is reported in its line while the others still sync', async () => {
    const result = await ledger('sync');

    expect(result.exitCode).toBe(0);
    const lines = result.stdout.trim().split('\n');
    expect(lines[1]).toStartWith('whatsapp: FAILED: ENOENT');
    expect(lines.toSpliced(1, 1)).toEqual([
        'slack: nothing to read',
        'gmail: 0 new items of 0 messages read (the whole mailbox listed)',
        'tasks: 1 new items from cursor 0',
        'tasks: NOT SYNCED: activity before the last 7 days is no longer kept',
        'broken: FAILED: Environment variable LEDGER_TEST_MISSING_KEY is not set. Caller: broken',
    ]);
});

test('a source that is not configured is refused, by sync and by the filters', async () => {
    const sync = await ledger('sync', 'linear');
    const list = await ledger('list', '--source', 'linear');

    expect([sync.exitCode, sync.stderr]).toEqual([
        1,
        'Cannot sync "linear": one of slack, whatsapp, gmail, tasks, broken\n',
    ]);
    expect([list.exitCode, list.stderr]).toEqual([
        1,
        'Unknown --source "linear": one of slack, whatsapp, gmail, tasks, broken, agent\n',
    ]);
});

test('two sources of one name, or one named agent, are refused when the commands are defined', () => {
    const database = defineEnvVariable('LEDGER_UNUSED');
    const source = (name: string): LedgerSource =>
        defineLedgerSource({ name, deps: {}, setup: () => ({ sync: () => Promise.resolve({ lines: [] }) }) });

    expect(() => defineLedgerCommands({ database, sources: [source('gmail'), source('gmail')] })).toThrow(
        'Two ledger sources are named "gmail"',
    );
    expect(() => defineLedgerCommands({ database, sources: [source('agent')] })).toThrow(
        'A ledger source cannot be named "agent"',
    );
    expect(defineLedgerCommands({ database, sources: [source('gmail'), source('gmail-work')] })).toHaveLength(9);
});
