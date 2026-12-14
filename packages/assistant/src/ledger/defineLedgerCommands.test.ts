import { readFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import { defineGmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import {
    CLIENT_KEYS,
    GMAIL_TOKENS,
    startFakeGoogle,
    testAuthOptions,
    tokensValue,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';
import { GoogleEndpoints } from '@nzyme/google-auth/GoogleEndpoints.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';

import { defineLedgerCommands } from './defineLedgerCommands.js';
import { LedgerCursors } from './LedgerCursors.js';
import { LedgerDatabasePath } from './LedgerDatabase.js';
import { LedgerItems } from './LedgerItems.js';
import type { NewLedgerItem } from './ledgerSchema.js';
import type { LedgerSource } from './LedgerSource.js';
import { defineLedgerSource } from './LedgerSource.js';
import { defineGmailLedgerSource } from './sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from './sources/whatsapp/defineWhatsAppLedgerSource.js';
import type { WhatsAppChats } from './sources/whatsapp/WhatsAppTypes.js';

const EMAIL = 'me@example.com';
/** Never set: the `broken` source cannot resolve it. */
const LEDGER_TEST_MISSING_KEY = defineEnvVariable('LEDGER_TEST_MISSING_KEY');

/** An empty mailbox, signed in: the Gmail source reads it through the real sign-in and client. */
const google = startFakeGoogle({
    email: EMAIL,
    scopes: gmailService.scopes,
    api: request =>
        new URL(request.url).pathname.endsWith('/profile')
            ? Response.json({ emailAddress: EMAIL, historyId: '1' })
            : Response.json({ messages: [] }),
});
const store = createMemoryStore({ id: 'only', data: { ...CLIENT_KEYS, [GMAIL_TOKENS.name]: tokensValue(EMAIL) } });
const TestGmail = defineGmailClient({
    prefix: 'gmail',
    service: gmailService,
    auth: defineGoogleAuth(testAuthOptions({ store: store.store, tokens: GMAIL_TOKENS })),
});

/**
 * The sources a consumer would name `slack`, `whatsapp` and `gmail` (WhatsApp failing on a missing chats file, Gmail
 * reading an empty mailbox), `tasks`, a source defined here with a cursor and a gap, and `broken`, whose key is never
 * set.
 */
const SOURCES: LedgerSource[] = [
    defineLedgerSource({
        name: 'slack',
        deps: {},
        setup: () => ({ sync: () => Promise.resolve({ lines: ['nothing to read'] }) }),
    }),
    defineWhatsAppLedgerSource({
        chats: async (): Promise<WhatsAppChats> => {
            const text = await readFile('/nonexistent/chats.json', 'utf8');
            return { groups: [text], people: [] };
        },
    }),
    defineGmailLedgerSource({ gmail: TestGmail }),
    defineLedgerSource({
        // A task tracker's activity feed: it keeps only recent days, so a cursor older than that is a gap.
        name: 'tasks',
        deps: { items: LedgerItems, cursors: LedgerCursors },
        setup: ({ items, cursors }) => ({
            sync(now) {
                const cursor = Number(cursors.read('tasks', 'cursor') ?? 0);
                const added = items.insert([
                    {
                        source: 'tasks',
                        sourceId: `event-${cursor + 1}`,
                        place: 'project-1',
                        placeName: 'Project 1',
                        title: `Task event ${cursor + 1}`,
                        happenedAt: new Date(Date.UTC(2026, 11, 10, 12, cursor + 1)),
                        syncedAt: now,
                    },
                ]);
                cursors.write({ source: 'tasks', key: 'cursor', value: String(cursor + 1), at: now });
                return Promise.resolve({
                    lines: [`${added} new items from cursor ${cursor}`],
                    gaps: cursor === 0 ? ['activity before the last 7 days is no longer kept'] : [],
                });
            },
        }),
    }),
    defineLedgerSource({
        name: 'broken',
        deps: { key: LEDGER_TEST_MISSING_KEY },
        setup: ({ key }) => ({ sync: () => Promise.resolve({ lines: [`read with ${key}`] }) }),
    }),
];
const COMMANDS = defineLedgerCommands({ sources: SOURCES });

afterAll(async () => {
    await google.stop();
});

let dir: string;
let path: string;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-cli-'));
    path = join(dir, 'ledger.sqlite');
    insert([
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

/** Runs `ledger …` in-process on this test's ledger file, as one command run of the CLI. */
function ledger(...args: string[]) {
    const { container } = createTestContainer();
    container.set(EnvVariables, {});
    container.set(GoogleEndpoints, google.endpoints);
    container.set(LedgerDatabasePath, path);
    return runCommands({ commands: COMMANDS, args: ['ledger', ...args], container });
}

/** Stores items in this test's ledger file, as a source's sync would. */
function insert(items: NewLedgerItem[]) {
    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, path);
    container.resolve(LedgerItems).insert(items);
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

test('filtered, the source verdict, is not an outcome mark or note give, but list finds it', async () => {
    const marked = await ledger('mark', '1', '--outcome', 'filtered', '--told');
    const noted = await ledger('note', 'Filtered by hand', '--outcome', 'filtered');

    expect(marked.exitCode).toBe(1);
    expect(marked.stderr).toBe(
        'Invalid --outcome "filtered": one of task, comment, archived, nothing, triage, handled\n',
    );
    expect(noted.exitCode).toBe(1);
    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3]);
    expect((await ledger('list', '--outcome', 'filtered')).stdout).toBe('No items.\n');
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
    insert(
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
    insert([slackItem(4, '#sigma-openloop', 'Arrived after the read')]);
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
    insert([5, 6].map(n => ({ ...slackItem(n, '#general', 'On my way'), author: 'me', source: 'whatsapp' as const })));

    expect(ids((await ledger('list', '--new', '--author', 'me')).stdout)).toEqual([4, 5]);
    await ledger('mark', '--author', 'me', '--source', 'whatsapp', '--through', '5', '--outcome', 'nothing', '--told');

    expect(ids((await ledger('list', '--new')).stdout)).toEqual([1, 2, 3]);
});

test('a stretch leaves thread replies new: reading the channel did not show them', async () => {
    insert([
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
    insert([{ ...slackItem(4, '#sigma-openloop', 'In a thread'), thread: '1700000001.000100' }]);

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
    const source = (name: string): LedgerSource =>
        defineLedgerSource({ name, deps: {}, setup: () => ({ sync: () => Promise.resolve({ lines: [] }) }) });

    expect(() => defineLedgerCommands({ sources: [source('gmail'), source('gmail')] })).toThrow(
        'Two ledger sources are named "gmail"',
    );
    expect(() => defineLedgerCommands({ sources: [source('agent')] })).toThrow(
        'A ledger source cannot be named "agent"',
    );
    expect(defineLedgerCommands({ sources: [source('gmail'), source('gmail-work')] })).toHaveLength(10);
});

test('refilter runs the sources that filter, and refuses one that does not', async () => {
    const refiltered: string[] = [];
    const commands = defineLedgerCommands({
        sources: [
            ...SOURCES,
            defineLedgerSource({
                name: 'mail',
                refilters: true,
                deps: {},
                setup: () => ({
                    sync: () => Promise.resolve({ lines: [] }),
                    refilter: now => {
                        refiltered.push(now.toISOString());
                        return Promise.resolve({ lines: ['2 of 5 new items filtered'] });
                    },
                }),
            }),
        ],
    });
    const run = (...args: string[]) => {
        const { container } = createTestContainer();
        container.set(LedgerDatabasePath, path);
        return runCommands({ commands, args: ['ledger', ...args], container });
    };

    const all = await run('refilter');
    const one = await run('refilter', 'mail');
    const slack = await run('refilter', 'slack');
    const none = await ledger('refilter');

    expect([all.exitCode, all.stdout]).toEqual([0, 'mail: 2 of 5 new items filtered\n']);
    expect([one.exitCode, one.stdout]).toEqual([0, 'mail: 2 of 5 new items filtered\n']);
    expect(refiltered).toHaveLength(2);
    expect([slack.exitCode, slack.stderr]).toEqual([1, 'Cannot refilter "slack": one of mail\n']);
    expect([none.exitCode, none.stderr]).toEqual([1, 'No source of this ledger filters what it brings in.\n']);
});
