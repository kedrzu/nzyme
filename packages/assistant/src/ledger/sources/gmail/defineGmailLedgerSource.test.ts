import { mkdtempSync, rmSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, jest, test } from 'bun:test';

import { CliBinaryName } from '@nzyme/cli-core/CliBinaryName.js';
import { CommandScope } from '@nzyme/cli-core/Command.js';
import { defineGmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import type { GmailMessageSummary } from '@nzyme/gmail-cli/GmailMessageSummary.js';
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
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';
import { assert } from '@nzyme/utils/assert.js';

import { LedgerDatabasePath } from '../../LedgerDatabase.js';
import type { LedgerItemFilter, LedgerProcessingResult } from '../../LedgerItems.js';
import { LedgerItems } from '../../LedgerItems.js';
import type { GmailLedgerSourceOptions } from './defineGmailLedgerSource.js';
import { defineGmailLedgerSource } from './defineGmailLedgerSource.js';

const EMAIL = 'me@example.com';
const NOW = new Date(Date.UTC(2026, 11, 11, 8));
const DONE_LABEL_ID = 'Label_7';
const SKIP_LABEL_ID = 'Label_9';

/** One message as the fake mailbox holds it. */
interface MailboxMessage {
    id: string;
    threadId: string;
    labelIds: string[];
    receivedAt: number;
    from: string;
    subject: string;
}

let dir: string;
/** The mailbox, oldest first; a message's position is its history id. */
let mailbox: MailboxMessage[];
/** History ids from this one on are still kept; older ones Gmail answers as gone. */
let oldestKeptHistory: number;
/** Messages read before the fake fails, to cut a sync short; unlimited when `undefined`. */
let readsBeforeFailure: number | undefined;
/** Message reads the fake answers with Gmail's per-minute quota error before it reads again. */
let quotaErrors: number;
let reads: string[];
/** Message reads asked for, failed ones included. */
let readAttempts: number;
/** Minutes since the first message, one more for each message made. */
let clock: number;
let google: ReturnType<typeof startFakeGoogle>;

function message(id: string, threadId: string, labelIds: string[], subject: string, from = 'Anna <anna@x.test>') {
    return { id, threadId, labelIds, receivedAt: Date.UTC(2026, 0, 1) + clock++ * 60_000, from, subject };
}

beforeEach(() => {
    // The source waits between its calls and after a quota error as Gmail's quota asks: fake time lets it pass at once.
    jest.useFakeTimers();
    dir = mkdtempSync(join(tmpdir(), 'ledger-gmail-'));
    oldestKeptHistory = 0;
    quotaErrors = 0;
    readsBeforeFailure = undefined;
    reads = [];
    readAttempts = 0;
    clock = 0;
    mailbox = [
        message('m1', 't1', ['INBOX', 'UNREAD'], 'Amendment'),
        message('m2', 't1', ['SENT'], 'Re: Amendment', 'Me <me@healed.care>'),
        message('m3', 't2', [DONE_LABEL_ID], 'Old invoice', 'billing@vendor.test'),
        message('m4', 't3', ['IMPORTANT'], 'Archived news'),
        message('m5', 't4', ['DRAFT'], 'Unsent'),
        message('m6', 't5', ['SPAM'], 'Win'),
        message('m7', 't6', ['TRASH', 'INBOX'], 'Thrown away'),
        message('m8', 't7', ['SENT', 'INBOX'], 'Note to self', 'Me <me@healed.care>'),
    ];
    google = startFakeGoogle({ email: EMAIL, scopes: gmailService.scopes, api: answerGmail });
});

afterEach(async () => {
    jest.useRealTimers();
    await google.stop();
    rmSync(dir, { recursive: true, force: true });
});

test('the first sync takes in the whole mailbox, mail the old run handled as processed and told', async () => {
    const ledger = createLedger();

    const report = await ledger.sync({ handledLabel: 'AI/Done' });

    expect(report).toEqual({ lines: ['4 new items of 4 messages read (the whole mailbox listed)'] });
    expect(
        ledger.items().map(item => [item.sourceId, item.title, item.author, item.outcome, item.toldAt != null]),
    ).toEqual([
        ['m1', 'Amendment', 'Anna', null, false],
        ['m3', 'Old invoice', 'billing@vendor.test', 'handled', true],
        ['m4', 'Archived news', 'Anna', null, false],
        ['m8', 'Note to self', 'Me', null, false],
    ]);
    const first = ledger.items()[0];
    expect([first?.place, first?.placeName, first?.link]).toEqual([
        't1',
        'Amendment',
        'https://mail.google.com/mail/u/0/#all/t1',
    ]);
});

test('the next sync reads only what changed: a new message in an old thread is a new item', async () => {
    await createLedger().sync({ handledLabel: 'AI/Done' });
    reads = [];
    mailbox.push(message('m9', 't1', ['INBOX', DONE_LABEL_ID], 'Re: Amendment'));
    const ledger = createLedger();

    const report = await ledger.sync({ handledLabel: 'AI/Done' });

    expect(report).toEqual({ lines: ['1 new items of 1 messages read'] });
    expect(reads).toEqual(['m9']);
    // The label counts only at the first sync: after it, the ledger is the record.
    expect(ledger.items().at(-1)).toMatchObject({ sourceId: 'm9', place: 't1', processedAt: null });
});

test('history Gmail no longer keeps means a full listing again, with nothing stored twice', async () => {
    await createLedger().sync({ handledLabel: 'AI/Done' });
    mailbox.push(message('m9', 't8', ['INBOX'], 'While away'));
    oldestKeptHistory = 100;
    reads = [];
    const ledger = createLedger();

    const report = await ledger.sync({ handledLabel: 'AI/Done' });

    expect(report).toEqual({ lines: ['1 new items of 5 messages read (the whole mailbox listed)'] });
    expect(reads).toEqual(['m9']);
    expect(ledger.items()).toHaveLength(5);
});

test('a first sync cut short keeps what it stored, and the next one goes on without reading it again', async () => {
    mailbox.push(...Array.from({ length: 600 }, (_, n) => message(`x${n}`, `tx${n}`, ['INBOX'], `Bulk ${n}`)));
    readsBeforeFailure = 550;
    const cut = createLedger();
    await expect(cut.sync({ handledLabel: 'AI/Done' })).rejects.toThrow('connection reset');
    expect(cut.total()).toBe(500);
    // The failed read is the last call sent: nothing is left waiting for its turn.
    expect(jest.getTimerCount()).toBe(0);
    expect(readAttempts).toBe(551);

    readsBeforeFailure = undefined;
    reads = [];
    const report = await createLedger().sync({ handledLabel: 'AI/Done' });

    expect(report).toEqual({ lines: ['104 new items of 604 messages read (the whole mailbox listed)'] });
    expect(reads).toHaveLength(104);
});

test('without a handled label the first sync takes everything in as new', async () => {
    const ledger = createLedger();

    await ledger.sync({});

    expect(ledger.items().map(item => [item.sourceId, item.outcome, item.processedAt])).toEqual([
        ['m1', null, null],
        ['m3', null, null],
        ['m4', null, null],
        ['m8', null, null],
    ]);
});

test('the handled label is found ignoring case and surrounding spaces', async () => {
    const ledger = createLedger();

    await ledger.sync({ handledLabel: ' ai/done ' });

    expect(ledger.items().find(item => item.sourceId === 'm3')?.outcome).toBe('handled');
});

test("a read that ran into Gmail's per-minute quota is sent again after the wait", async () => {
    quotaErrors = 2;
    const ledger = createLedger();
    const start = Date.now();

    const report = await ledger.sync({});

    expect(report).toEqual({ lines: ['4 new items of 4 messages read (the whole mailbox listed)'] });
    expect(readAttempts).toBe(6);
    // A minute's wait after each quota error.
    expect(Date.now() - start).toBeGreaterThanOrEqual(2 * 60_000);
});

test("an item's link is the one the source makes from its thread", async () => {
    const ledger = createLedger();

    await ledger.sync({ link: thread => `https://mail.google.com/mail/u/1/#all/${thread}` });

    expect(ledger.items()[0]?.link).toBe('https://mail.google.com/mail/u/1/#all/t1');
});

test('skip is asked of every message read: true goes in filtered and told, false new', async () => {
    mailbox.push(message('m9', 't8', ['INBOX', SKIP_LABEL_ID], 'Weekly digest', 'News <news@acme.test>'));
    const seen: GmailMessageSummary[] = [];
    const skip = (summary: GmailMessageSummary) => {
        seen.push(summary);
        return summary.labels.includes('AI/Skip');
    };
    const ledger = createLedger();

    const first = await ledger.sync({ skip });
    mailbox.push(
        message('m10', 't9', ['INBOX', SKIP_LABEL_ID], 'Build passed'),
        message('m11', 't10', ['INBOX'], 'Hi'),
    );
    const next = await ledger.sync({ skip });

    expect(first.lines).toEqual(['5 new items of 5 messages read (the whole mailbox listed)', '1 of them filtered']);
    expect(next.lines).toEqual(['2 new items of 2 messages read', '1 of them filtered']);
    expect(
        ledger.items().map(item => [item.sourceId, item.outcome, item.processedAt != null, item.toldAt != null]),
    ).toEqual([
        ['m1', null, false, false],
        ['m3', null, false, false],
        ['m4', null, false, false],
        ['m8', null, false, false],
        ['m9', 'filtered', true, true],
        ['m10', 'filtered', true, true],
        ['m11', null, false, false],
    ]);
    // Labels by name, Gmail's own too; an id with no label stays the id.
    expect(seen.find(summary => summary.id === 'm9')).toEqual({
        id: 'm9',
        threadId: 't8',
        from: { name: 'News', address: 'news@acme.test' },
        to: [{ name: 'Me', address: 'me@example.com' }],
        subject: 'Weekly digest',
        labels: ['INBOX', 'AI/Skip'],
        receivedAt: new Date(mailbox.find(m => m.id === 'm9')?.receivedAt ?? 0),
    });
    expect(seen.find(summary => summary.id === 'm3')?.labels).toEqual(['AI/Done']);
    // Never asked of what did not reach the person.
    expect(seen.map(summary => summary.id)).not.toContain('m5');
    expect(ledger.list({ state: 'new' }).map(item => item.sourceId)).toEqual(['m1', 'm3', 'm4', 'm8', 'm11']);
    expect(ledger.list({ state: 'untold' })).toEqual([]);
    expect(ledger.list({ outcome: 'filtered' }).map(item => item.sourceId)).toEqual(['m9', 'm10']);
});

test('an async skip is awaited, and the handled label wins over it at the first sync', async () => {
    const ledger = createLedger();

    await ledger.sync({
        handledLabel: 'AI/Done',
        skip: async summary => {
            await Promise.resolve();
            return summary.from.address.endsWith('vendor.test') || summary.subject === 'Archived news';
        },
    });

    expect(ledger.items().map(item => [item.sourceId, item.outcome])).toEqual([
        ['m1', null],
        ['m3', 'handled'],
        ['m4', 'filtered'],
        ['m8', null],
    ]);
});

test('refilter asks skip again of the items still new, and leaves processed ones as they are', async () => {
    const ledger = createLedger();
    await ledger.sync({});
    const [m1, m3] = ledger.items();
    assert(m1 && m3);
    ledger.markProcessed([m3.id], { outcome: 'task', outcomeLink: null, told: false, at: NOW });
    for (const labelled of mailbox.filter(m => m.id === 'm1' || m.id === 'm3' || m.id === 'm4')) {
        labelled.labelIds.push(SKIP_LABEL_ID);
    }
    reads = [];

    const report = await ledger.refilter({ skip: summary => summary.labels.includes('AI/Skip') });

    expect(report.lines).toEqual(['2 of 3 new items filtered']);
    // Only the new items are read again.
    expect(reads).toEqual(['m1', 'm4', 'm8']);
    expect(ledger.items().map(item => [item.sourceId, item.outcome, item.toldAt != null])).toEqual([
        ['m1', 'filtered', true],
        ['m3', 'task', false],
        ['m4', 'filtered', true],
        ['m8', null, false],
    ]);
});

test('only a source with skip refilters', () => {
    expect(defineGmailLedgerSource({ gmail: createLedger().gmail }).refilters).toBe(false);
    expect(defineGmailLedgerSource({ gmail: createLedger().gmail, skip: () => false }).refilters).toBe(true);
});

/**
 * The ledger in this test's file and a Gmail source on the fake mailbox, signed in as {@link EMAIL}: the real sign-in
 * and client, pointed at the fake through `GoogleEndpoints`. One per command run, as the CLI makes them.
 */
function createLedger() {
    const { container } = createTestContainer();
    container.set(EnvVariables, {});
    container.set(GoogleEndpoints, google.endpoints);
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));

    const store = createMemoryStore({
        id: 'only',
        data: { ...CLIENT_KEYS, [GMAIL_TOKENS.name]: tokensValue(EMAIL) },
    });
    const auth = defineGoogleAuth(testAuthOptions({ store: store.store, tokens: GMAIL_TOKENS }));
    const Gmail = defineGmailClient({ prefix: 'gmail', service: gmailService, auth });

    return {
        sync(options: Omit<GmailLedgerSourceOptions, 'gmail'>) {
            const scope = container.createChild(CommandScope);
            scope.set(CliBinaryName, 'nzyme');
            return onFakeTime(scope.resolve(defineGmailLedgerSource({ ...options, gmail: Gmail })).sync(NOW));
        },
        refilter(options: Omit<GmailLedgerSourceOptions, 'gmail'>) {
            const scope = container.createChild(CommandScope);
            scope.set(CliBinaryName, 'nzyme');
            return onFakeTime(scope.resolve(defineGmailLedgerSource({ ...options, gmail: Gmail })).refilter!(NOW));
        },
        gmail: Gmail,
        list: (filter: Omit<LedgerItemFilter, 'limit'>) =>
            container.resolve(LedgerItems).list({ ...filter, limit: 1000 }).items,
        markProcessed: (ids: number[], result: LedgerProcessingResult) =>
            container.resolve(LedgerItems).markProcessed(ids, result),
        items: () => container.resolve(LedgerItems).list({ source: 'gmail', limit: 1000 }).items,
        total: () => container.resolve(LedgerItems).list({ limit: 1 }).total,
    };
}

/** Waits for the promise, letting the fake time on to each timer it sets as soon as the calls before it are answered. */
async function onFakeTime<T>(promise: Promise<T>): Promise<T> {
    const pending = Symbol('pending');
    for (;;) {
        // A file-system round trip, not `setImmediate`: on Linux, Bun under fake timers can leave an immediate
        // unrun while the loop waits for I/O, which stalls the sync until the test times out.
        const tick = stat(dir).then((): typeof pending => pending);
        const result = await Promise.race([promise, tick]);
        if (result !== pending) {
            return result;
        }
        jest.advanceTimersToNextTimer();
    }
}

/** The Gmail API over {@link mailbox}, as the sync calls it. */
function answerGmail(request: Request): Response {
    const url = new URL(request.url);
    const path = url.pathname.replace('/gmail/v1/users/me/', '').split('/');
    const query = url.searchParams;

    switch (path[0]) {
        case 'profile':
            return Response.json({ emailAddress: EMAIL, historyId: String(mailbox.length) });
        case 'labels':
            return Response.json({
                labels: [
                    { id: 'INBOX', name: 'INBOX' },
                    { id: DONE_LABEL_ID, name: 'AI/Done' },
                    { id: SKIP_LABEL_ID, name: 'AI/Skip' },
                ],
            });
        case 'history':
            return answerHistory(Number(query.get('startHistoryId')), Number(query.get('pageToken') ?? 0));
        case 'messages':
            return path[1]
                ? answerMessage(path[1])
                : answerSearch(query.get('q') ?? '', Number(query.get('pageToken') ?? 0));
        default:
            return Response.json({ error: { code: 404, message: 'Not found' } }, { status: 404 });
    }
}

/** What was added from the history id on, two a page; gone (404) before {@link oldestKeptHistory}. */
function answerHistory(start: number, from: number) {
    if (start < oldestKeptHistory) {
        return Response.json({ error: { code: 404, message: 'Requested entity was not found.' } }, { status: 404 });
    }
    const added = mailbox.slice(start).map(m => m.id);
    return Response.json({
        history: added.slice(from, from + 2).map(id => ({ messagesAdded: [{ message: { id } }] })),
        historyId: String(mailbox.length),
        nextPageToken: from + 2 < added.length ? String(from + 2) : undefined,
    });
}

/** The two searches the sync makes, spam and trash left out as Gmail leaves them, newest first, three a page. */
function answerSearch(q: string, start: number) {
    const labels = (m: MailboxMessage) => new Set(m.labelIds);
    const listed = mailbox.filter(m => !labels(m).has('SPAM') && !labels(m).has('TRASH'));
    const found =
        q === '-in:drafts -in:chats'
            ? listed.filter(m => !labels(m).has('DRAFT'))
            : q === 'in:sent -in:inbox'
              ? listed.filter(m => labels(m).has('SENT') && !labels(m).has('INBOX'))
              : undefined;
    if (!found) {
        return Response.json({ error: { code: 400, message: `unexpected query ${q}` } }, { status: 400 });
    }
    const ids = found.map(m => m.id).toReversed();
    return Response.json({
        messages: ids.slice(start, start + 3).map(id => ({ id })),
        nextPageToken: start + 3 < ids.length ? String(start + 3) : undefined,
    });
}

/** One message's metadata; a failure once {@link readsBeforeFailure} runs out. */
function answerMessage(id: string) {
    readAttempts++;
    if (quotaErrors > 0) {
        quotaErrors--;
        return Response.json({ error: { code: 429, message: 'Quota exceeded' } }, { status: 429 });
    }
    if (readsBeforeFailure !== undefined && readsBeforeFailure-- <= 0) {
        return Response.json({ error: { code: 400, message: 'connection reset' } }, { status: 400 });
    }
    reads.push(id);
    const found = mailbox.find(m => m.id === id);
    if (!found) {
        return Response.json({ error: { code: 404, message: 'Not found' } }, { status: 404 });
    }
    return Response.json({
        id,
        threadId: found.threadId,
        labelIds: found.labelIds,
        internalDate: String(found.receivedAt),
        payload: {
            headers: [
                { name: 'From', value: found.from },
                { name: 'To', value: 'Me <me@example.com>' },
                { name: 'Subject', value: found.subject },
            ],
        },
    });
}
