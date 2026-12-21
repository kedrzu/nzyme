import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import { startFakeGmail } from '@nzyme/gmail-cli/__fixtures__/fakeGmail.js';
import { defineGmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import {
    CLIENT_KEYS,
    GMAIL_TOKENS,
    testAuthOptions,
    tokensValue,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';
import { GoogleEndpoints } from '@nzyme/google-auth/GoogleEndpoints.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';

import { defineLedgerCommands } from '../../defineLedgerCommands.js';
import { LedgerClock } from '../../LedgerClock.js';
import { LedgerDatabase, LedgerDatabasePath } from '../../LedgerDatabase.js';
import { LedgerDeferrals } from '../../LedgerDeferrals.js';
import { LedgerItems } from '../../LedgerItems.js';
import { ledgerDeferrals } from '../../ledgerSchema.js';
import type { GmailDeferralHandlerOptions } from './defineGmailDeferralHandler.js';
import { defineGmailDeferralHandler } from './defineGmailDeferralHandler.js';

const EMAIL = 'me@example.com';
const ARRIVED = new Date(2026, 11, 1, 10).getTime();
const NOW = new Date(2026, 11, 21, 8);
const HOUR = 3_600_000;
/** Due by {@link NOW}. */
const DUE = ['--until', '2026-12-10'];

let dir: string;
let gmail: ReturnType<typeof startFakeGmail>;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-gmail-defer-'));
});

afterEach(async () => {
    // Nothing was sent, and nothing deleted for good.
    expect(gmail.violations).toEqual([]);
    await gmail.stop();
    rmSync(dir, { recursive: true, force: true });
});

test('a mail gets its label and leaves the inbox on its day in one write, its actions kept in the history', async () => {
    openMailbox('a');
    await ledger('defer', '1', ...DUE, '--then', 'label:Old', '--then', 'archive');
    expect(labelsOf('a')).toEqual(['INBOX', 'UNREAD', 'Auto']);
    gmail.requests.length = 0;

    expect(await expire()).toEqual({ code: 0, lines: ['1 done nothing changed since'] });

    expect(labelsOf('a')).toEqual(['UNREAD', 'Old']);
    expect(writes()).toEqual(['/labels', '/threads/a/modify']);
    expect(history()).toEqual([
        {
            result: 'done',
            actions: [
                { name: 'label', argument: 'Old' },
                { name: 'archive', argument: null },
            ],
        },
    ]);
});

test('each action has its effect, the last one on a label wins, and a missing label is created once', async () => {
    openMailbox('a', 'b', 'c', 'd', 'e');
    gmail.messages[0]!.labelIds!.push('Label_news');
    const then = (id: string, ...actions: string[]) =>
        ledger('defer', id, ...DUE, ...actions.flatMap(action => ['--then', action]));
    await then('1', 'unlabel:news', 'unlabel:Missing', 'read');
    await then('2', 'trash');
    await then('3', 'label:Clients/A', 'archive');
    await then('4', 'label:clients/a');
    await then('5', 'label:Foo', 'unlabel:foo');

    expect((await expire()).lines.map(line => line.split(' ')[1])).toEqual(['done', 'done', 'done', 'done', 'done']);

    expect(labelsOf('a')).toEqual(['INBOX']);
    expect(labelsOf('b')).toEqual(['INBOX', 'UNREAD', 'TRASH']);
    expect(labelsOf('c')).toEqual(['UNREAD', 'Clients/A']);
    expect(labelsOf('d')).toEqual(['INBOX', 'UNREAD', 'Clients/A']);
    expect(labelsOf('e')).toEqual(['INBOX', 'UNREAD']);
    expect(createdLabels()).toEqual(['Auto', 'Clients/A']);
});

test('a mail starred, answered or without its label goes back to the agent, one thrown away is gone', async () => {
    openMailbox('starred', 'answered', 'unlabelled', 'trashed', 'deleted', 'one-trashed');
    addMessage({ threadId: 'one-trashed', id: 'one-trashed-2', after: HOUR });
    await ledger('defer', '1', '2', '3', '4', '5', '6', ...DUE, '--then', 'label:Old');
    message('starred').labelIds!.push('STARRED');
    addMessage({ threadId: 'answered', id: 'answer', after: HOUR });
    message('unlabelled').labelIds = ['INBOX'];
    message('trashed').labelIds!.push('TRASH');
    gmail.messages.splice(gmail.messages.indexOf(message('deleted')), 1);
    // The later message of a conversation thrown away is no news, and the deferred one is still there.
    message('one-trashed-2').labelIds!.push('TRASH');
    addMessage({ threadId: 'one-trashed', id: 'draft', after: 2 * HOUR, labelIds: ['DRAFT'] });
    gmail.requests.length = 0;

    const expected = [
        '1 review starred',
        '2 review a newer message in the thread',
        '3 review no label Auto',
        '4 gone already in the Trash or deleted',
        '5 gone already in the Trash or deleted',
        '6 done nothing changed since',
    ];
    expect((await expire({ dryRun: true })).lines).toEqual(expected);
    // Not even the label the last one needs is created.
    expect(writes()).toEqual([]);

    expect(await expire()).toEqual({ code: 0, lines: expected });
    expect(labelsOf('starred')).toEqual(['INBOX', 'UNREAD', 'STARRED']);
    expect(labelsOf('answered')).toEqual(['INBOX', 'UNREAD']);
    expect(newItemIds()).toEqual([1, 2, 3]);
});

test('a deferred mail thrown away is gone whatever its plan, and what is left of its thread is not touched', async () => {
    openMailbox();
    for (const thread of ['trashed', 'deleted', 'trashed-review', 'deleted-review']) {
        addMessage({ threadId: thread, id: thread });
        addMessage({ threadId: thread, id: `${thread}-deferred`, after: HOUR });
        storeItem(`${thread}-deferred`);
    }
    await ledger('defer', '1', '2', ...DUE, '--then', 'trash');
    await ledger('defer', '3', '4', ...DUE);
    for (const id of ['trashed-deferred', 'trashed-review-deferred']) {
        message(id).labelIds!.push('TRASH');
    }
    for (const id of ['deleted-deferred', 'deleted-review-deferred']) {
        gmail.messages.splice(gmail.messages.indexOf(message(id)), 1);
    }

    expect((await expire()).lines).toEqual([1, 2, 3, 4].map(id => `${id} gone already in the Trash or deleted`));
    expect(labelsOf('trashed')).toEqual(['INBOX', 'UNREAD']);
    expect(labelsOf('deleted')).toEqual(['INBOX', 'UNREAD']);
    expect(newItemIds()).toEqual([]);
});

test('an older mail with a plan does not take along a newer one deferred for review', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    await ledger('defer', '1', ...DUE, '--then', 'trash');
    await ledger('defer', '2', ...DUE);

    expect((await expire()).lines).toEqual(['1 review a newer message in the thread', '2 review deferred for review']);
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD']);
    expect(newItemIds()).toEqual([1, 2]);
});

test('a plan still runs after a newer mail of the thread was done in an earlier run, and after both failed', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    // The newer one expires first.
    await ledger('defer', '2', '--until', '2026-12-09', '--then', 'label:Old');
    await ledger('defer', '1', '--until', '2026-12-10', '--then', 'read');
    gmail.refusedThreads.add('talk');
    expect((await expire()).lines).toEqual(['2 FAILED Quota exceeded', '1 FAILED Quota exceeded']);

    gmail.refusedThreads.clear();
    expect((await expire({ now: new Date(2026, 11, 9) })).lines).toEqual(['2 done nothing changed since']);
    // The label stays for the plan still open.
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD', 'Auto', 'Old']);
    expect((await expire()).lines).toEqual(['1 done nothing changed since']);
    expect(labelsOf('talk')).toEqual(['INBOX', 'Old']);
});

test('once a mail took its thread to the Trash, the next mail of the thread is gone', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    await ledger('defer', '1', '2', ...DUE, '--then', 'trash');

    expect((await expire()).lines).toEqual(['1 done nothing changed since', '2 gone already in the Trash or deleted']);
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD', 'TRASH']);
    expect(newItemIds()).toEqual([]);
});

test('deferring again with review takes the label off, unless another mail of the thread has a plan', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    await ledger('defer', '1', '2', ...DUE, '--then', 'archive');

    await ledger('defer', '1', ...DUE, '--then', 'review');
    expect(labelsOf('talk')).toContain('Auto');
    await ledger('defer', '2', ...DUE, '--then', 'review');
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD']);
});

test('a plan cancelled in Gmail stays cancelled, its day and note kept, when newer mails of the thread get plans', async () => {
    openMailbox('talk');
    for (const [id, after] of [
        ['newer', HOUR],
        ['newest', 2 * HOUR],
    ] as const) {
        addMessage({ threadId: 'talk', id, after });
        storeItem(id);
    }
    const deferredAt = new Date(2026, 11, 2, 9);
    await run({ args: ['defer', '1', ...DUE, '--note', 'Ask Anna', '--then', 'trash'], clock: () => deferredAt });
    takeLabelOff('talk');

    await ledger('defer', '2', '3', ...DUE, '--then', 'label:Old');

    const [cancelled] = openContainer().resolve(LedgerDeferrals).listOpen();
    expect(cancelled).toMatchObject({
        item: { id: 1 },
        until: new Date(2026, 11, 10),
        note: 'Ask Anna',
        actions: [],
        createdAt: deferredAt,
    });
    expect((await expire()).lines).toEqual([
        '1 review deferred for review',
        '2 done nothing changed since',
        '3 done nothing changed since',
    ]);
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD', 'Old']);
});

test('a command that fails after putting the label back revives no cancelled plan, not even of its own mail', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    await ledger('defer', '1', '2', ...DUE, '--then', 'trash');
    takeLabelOff('talk');

    // The clock is read after the label is written, for the row about to be stored.
    const { exitCode } = await run({
        args: ['defer', '2', ...DUE, '--then', 'label:Old'],
        clock: () => {
            throw new Error('Killed');
        },
    });
    expect(exitCode).toBe(1);
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD', 'Auto']);

    expect((await expire()).lines.map(line => line.split(' ')[1])).toEqual(['review', 'review']);
    expect(labelsOf('talk')).toEqual(['INBOX', 'UNREAD']);
});

test('without the label, a plan added later leaves the earlier one of the thread as it is', async () => {
    openMailbox('talk');
    addMessage({ threadId: 'talk', id: 'newer', after: HOUR });
    storeItem('newer');
    const options = { plannedLabel: false } as const;
    await ledgerWith(options, 'defer', '1', ...DUE, '--then', 'archive');
    await ledgerWith(options, 'defer', '2', ...DUE, '--then', 'read');

    expect((await expire(options)).lines).toEqual(['1 done nothing changed since', '2 done nothing changed since']);
    expect(labelsOf('talk')).toEqual([]);
});

test('the label action adds neither Spam nor Trash, and does nothing else of its list', async () => {
    openMailbox('a', 'b');
    await ledger('defer', '1', ...DUE, '--then', 'label:New', '--then', 'archive', '--then', 'label:spam');
    await ledger('defer', '2', ...DUE, '--then', 'label:New', '--then', 'label: Trash ');
    gmail.requests.length = 0;

    const { code, lines } = await expire();

    expect(code).toBe(1);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^1 FAILED .*"spam".*defer the mail again/);
    expect(lines[1]).toMatch(/^2 FAILED .*"Trash".*defer the mail again/);
    expect(writes()).toEqual([]);
    expect(openContainer().resolve(LedgerDeferrals).listOpen()).toHaveLength(2);
});

test('a write Gmail refuses leaves the mail deferred, the others go on, and the next run finishes it', async () => {
    openMailbox('a', 'b');
    await ledger('defer', '1', '2', ...DUE, '--then', 'archive');
    gmail.refusedThreads.add('a');

    expect(await expire()).toEqual({ code: 1, lines: ['1 FAILED Quota exceeded', '2 done nothing changed since'] });
    expect(labelsOf('a')).toEqual(['INBOX', 'UNREAD', 'Auto']);

    gmail.refusedThreads.clear();
    expect(await expire()).toEqual({ code: 0, lines: ['1 done nothing changed since'] });
    expect(labelsOf('a')).toEqual(['UNREAD']);
});

test('the label can have another name, or be turned off with the plan still done', async () => {
    openMailbox('a', 'b', 'c');
    const named = { plannedLabel: 'Planned' };
    await ledgerWith(named, 'defer', '1', ...DUE, '--then', 'archive');
    expect(labelsOf('a')).toEqual(['INBOX', 'UNREAD', 'Planned']);
    expect((await expire(named)).lines).toEqual(['1 done nothing changed since']);
    expect(labelsOf('a')).toEqual(['UNREAD']);

    for (const [id, thread, plannedLabel] of [
        ['2', 'b', false],
        ['3', 'c', ' '],
    ] as const) {
        await ledgerWith({ plannedLabel }, 'defer', id, ...DUE, '--then', 'archive');
        expect(labelsOf(thread)).toEqual(['INBOX', 'UNREAD']);
        expect((await expire({ plannedLabel })).lines).toEqual([`${id} done nothing changed since`]);
        expect(labelsOf(thread)).toEqual(['UNREAD']);
    }
    expect(createdLabels()).toEqual(['Planned']);
});

/** Starts Gmail with a thread of one unread mail per name, each a processed item: 1, 2, 3… */
function openMailbox(...threads: string[]) {
    gmail = startFakeGmail({
        email: EMAIL,
        labels: [
            ...['INBOX', 'UNREAD', 'STARRED', 'SPAM', 'TRASH', 'DRAFT'].map(id => ({ id, name: id, type: 'system' })),
            { id: 'Label_news', name: 'News', type: 'user' },
        ],
    });
    for (const thread of threads) {
        addMessage({ threadId: thread, id: thread });
        storeItem(thread);
    }
}

interface AddMessageOptions {
    threadId: string;
    id: string;
    /** Milliseconds after the arrival of the first message. */
    after?: number;
    labelIds?: string[];
}

function addMessage({ threadId, id, after = 0, labelIds = ['INBOX', 'UNREAD'] }: AddMessageOptions) {
    const date = new Date(ARRIVED + after).toISOString();
    gmail.messages.push({ id, threadId, from: 'Anna <anna@x.test>', subject: threadId, date, labelIds: [...labelIds] });
}

function message(id: string) {
    return gmail.messages.find(candidate => candidate.id === id)!;
}

/** Takes the planned label off the whole thread, as the person does in Gmail to cancel its plans. */
function takeLabelOff(thread: string) {
    const planned = gmail.labels.find(label => label.name === 'Auto')!.id;
    for (const candidate of gmail.messages.filter(({ threadId }) => threadId === thread)) {
        candidate.labelIds = candidate.labelIds!.filter(id => id !== planned);
    }
}

/** The names of the labels of the thread's first message. */
function labelsOf(thread: string) {
    return message(thread).labelIds!.map(id => gmail.labels.find(label => label.id === id)?.name ?? id);
}

/** The names of the labels created in this test, oldest first. */
function createdLabels() {
    return gmail.labels.filter(label => label.id?.startsWith('Label_new_')).map(label => label.name);
}

function writes() {
    return gmail.requests.filter(request => request.method !== 'GET').map(request => request.path);
}

/** Stores the message as the source would, processed already. */
function storeItem(id: string) {
    const { threadId, date } = message(id);
    const happenedAt = new Date(date);
    openContainer()
        .resolve(LedgerItems)
        .insert([
            {
                source: 'gmail',
                sourceId: id,
                place: threadId,
                placeName: threadId,
                title: id,
                happenedAt,
                syncedAt: happenedAt,
                processedAt: happenedAt,
                outcome: 'nothing',
                toldAt: happenedAt,
            },
        ]);
}

/** A container on this test's ledger file and Gmail, as one command run of the CLI makes it. */
function openContainer(clock = () => NOW) {
    const { container } = createTestContainer();
    container.set(EnvVariables, {});
    container.set(GoogleEndpoints, gmail.endpoints);
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    container.set(LedgerClock, clock);
    return container;
}

function ledger(...args: string[]) {
    return ledgerWith({}, ...args);
}

function ledgerWith(options: HandlerOptions, ...args: string[]) {
    return run({ ...options, args, clock: () => NOW });
}

/** The options of the Gmail deferral handler, but for the client the tests sign in with. */
type HandlerOptions = Omit<GmailDeferralHandlerOptions, 'gmail'>;

interface RunOptions extends HandlerOptions {
    args: string[];
    clock: () => Date;
}

/** Runs `ledger …`, signed in through the real client as {@link EMAIL}. */
function run({ args, clock, ...options }: RunOptions) {
    const store = createMemoryStore({
        id: 'only',
        data: { ...CLIENT_KEYS, [GMAIL_TOKENS.name]: tokensValue(EMAIL) },
    });
    const auth = defineGoogleAuth(testAuthOptions({ store: store.store, tokens: GMAIL_TOKENS }));
    const client = defineGmailClient({ prefix: 'gmail', service: gmailService, auth });
    return runCommands({
        commands: defineLedgerCommands({
            sources: [],
            deferralHandlers: [defineGmailDeferralHandler({ ...options, gmail: client })],
        }),
        args: ['ledger', ...args],
        container: openContainer(clock),
    });
}

interface ExpireOptions extends HandlerOptions {
    now?: Date;
    dryRun?: boolean;
}

/** Runs `ledger expire` and returns its exit code, and the id, result and reason of each line. */
async function expire({ now = NOW, dryRun = false, ...options }: ExpireOptions = {}) {
    const { exitCode, stdout } = await run({
        ...options,
        args: ['expire', ...(dryRun ? ['--dry-run'] : [])],
        clock: () => now,
    });
    const lines = stdout.split('\n').filter(Boolean);
    return {
        code: exitCode,
        lines: lines.map(line => {
            const [id, result, , reason] = line.split('\t');
            return `${id} ${result} ${reason}`;
        }),
    };
}

/** What became of every closed deferral, oldest first. */
function history() {
    const db = openContainer().resolve(LedgerDatabase);
    return db.select({ result: ledgerDeferrals.result, actions: ledgerDeferrals.actions }).from(ledgerDeferrals).all();
}

function newItemIds() {
    const { items } = openContainer().resolve(LedgerItems).list({ state: 'new', limit: 10 });
    return items.map(item => item.id);
}
