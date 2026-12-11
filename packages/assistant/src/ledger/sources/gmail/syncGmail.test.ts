import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { LedgerDb } from '../../openLedgerDatabase.js';
import { openLedgerDatabase } from '../../openLedgerDatabase.js';
import { listLedgerItems } from '../../store/listLedgerItems.js';
import { readSyncState } from '../../store/readSyncState.js';
import type { GmailSyncApi, GmailSyncMessage } from './syncGmail.js';
import { syncGmail } from './syncGmail.js';

const NOW = new Date(Date.UTC(2026, 11, 11, 8));
const DONE_LABEL_ID = 'Label_7';

let dir: string;
let db: LedgerDb;
/** The mailbox, oldest first; a message's position is its history id. */
let mailbox: GmailSyncMessage[];
/** History ids from this one on are still kept; older ones Gmail answers as gone. */
let oldestKeptHistory: number;
/** Messages read before the fake fails, to cut a sync short; unlimited when `undefined`. */
let readsBeforeFailure: number | undefined;
let reads: string[];
/** Minutes since the first message, one more for each message made. */
let clock: number;

function message(id: string, threadId: string, labelIds: string[], subject: string, from = 'Anna <anna@x.test>') {
    return { id, threadId, labelIds, receivedAt: Date.UTC(2026, 0, 1) + clock++ * 60_000, from, subject };
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-gmail-'));
    db = openLedgerDatabase(join(dir, 'ledger.sqlite'));
    oldestKeptHistory = 0;
    readsBeforeFailure = undefined;
    reads = [];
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
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

const api: GmailSyncApi = {
    currentHistoryId: () => Promise.resolve(String(mailbox.length)),
    listMessageIds: (query, pageToken) => {
        const labels = (m: GmailSyncMessage) => new Set(m.labelIds);
        const listed = mailbox.filter(m => !labels(m).has('SPAM') && !labels(m).has('TRASH'));
        const found =
            query === '-in:drafts -in:chats'
                ? listed.filter(m => !labels(m).has('DRAFT'))
                : query === 'in:sent -in:inbox'
                  ? listed.filter(m => labels(m).has('SENT') && !labels(m).has('INBOX'))
                  : undefined;
        if (!found) {
            throw new Error(`unexpected query ${query}`);
        }
        // Newest first, three a page.
        const ids = found.map(m => m.id).toReversed();
        const start = Number(pageToken ?? 0);
        return Promise.resolve({
            ids: ids.slice(start, start + 3),
            next: start + 3 < ids.length ? String(start + 3) : undefined,
        });
    },
    listHistory: (startHistoryId, pageToken) => {
        const start = Number(startHistoryId);
        if (start < oldestKeptHistory) {
            return Promise.resolve(null);
        }
        const added = mailbox.slice(start).map(m => m.id);
        const from = Number(pageToken ?? 0);
        return Promise.resolve({
            messageIds: added.slice(from, from + 2),
            historyId: String(mailbox.length),
            next: from + 2 < added.length ? String(from + 2) : undefined,
        });
    },
    getMessage: id => {
        if (readsBeforeFailure !== undefined && readsBeforeFailure-- <= 0) {
            return Promise.reject(new Error('connection reset'));
        }
        reads.push(id);
        return Promise.resolve(mailbox.find(m => m.id === id) ?? null);
    },
    listLabels: () =>
        Promise.resolve([
            { id: 'INBOX', name: 'INBOX' },
            { id: DONE_LABEL_ID, name: 'AI/Done' },
        ]),
};

function sync() {
    return syncGmail(api, db, { source: 'gmail', now: NOW, handledLabel: 'AI/Done' });
}

function items() {
    return listLedgerItems(db, { limit: 100 }).items;
}

test('the first sync takes in the whole mailbox, mail the old run handled as processed and told', async () => {
    const result = await sync();

    expect(result).toEqual({ read: 4, added: 4, full: true });
    expect(items().map(item => [item.sourceId, item.title, item.author, item.outcome, item.toldAt != null])).toEqual([
        ['m1', 'Amendment', 'Anna', null, false],
        ['m3', 'Old invoice', 'billing@vendor.test', 'handled', true],
        ['m4', 'Archived news', 'Anna', null, false],
        ['m8', 'Note to self', 'Me', null, false],
    ]);
    const first = items()[0];
    expect([first?.place, first?.placeName, first?.link]).toEqual([
        't1',
        'Amendment',
        'https://mail.google.com/mail/u/0/#all/t1',
    ]);
});

test('the next sync reads only what changed: a new message in an old thread is a new item', async () => {
    await sync();
    reads = [];
    mailbox.push(message('m9', 't1', ['INBOX', DONE_LABEL_ID], 'Re: Amendment'));

    const result = await sync();

    expect(result).toEqual({ read: 1, added: 1, full: false });
    expect(reads).toEqual(['m9']);
    // The label counts only at the first sync: after it, the ledger is the record.
    expect(items().at(-1)).toMatchObject({ sourceId: 'm9', place: 't1', processedAt: null });
});

test('history Gmail no longer keeps means a full listing again, with nothing stored twice', async () => {
    await sync();
    mailbox.push(message('m9', 't8', ['INBOX'], 'While away'));
    oldestKeptHistory = 100;
    reads = [];

    const result = await sync();

    expect(result).toMatchObject({ added: 1, full: true });
    expect(reads).toEqual(['m9']);
    expect(items()).toHaveLength(5);
});

test('a first sync cut short keeps what it stored, and the next one goes on without reading it again', async () => {
    mailbox.push(...Array.from({ length: 600 }, (_, n) => message(`x${n}`, `tx${n}`, ['INBOX'], `Bulk ${n}`)));
    readsBeforeFailure = 550;
    await expect(sync()).rejects.toThrow('connection reset');
    expect(listLedgerItems(db, { limit: 1 }).total).toBe(500);

    readsBeforeFailure = undefined;
    reads = [];
    const result = await sync();

    expect(result).toMatchObject({ added: 104, full: true });
    expect(reads).toHaveLength(104);
});

test('a source under another name keeps its own history id, and its own items', async () => {
    await sync();
    mailbox.push(message('m9', 't8', ['INBOX'], 'For the other mailbox'));

    const other = await syncGmail(api, db, { source: 'gmail-work', now: NOW });

    expect(other).toMatchObject({ added: 5, full: true });
    expect(readSyncState(db, 'gmail', 'historyId')).toBe('8');
    expect(readSyncState(db, 'gmail-work', 'historyId')).toBe('9');
    expect(listLedgerItems(db, { source: 'gmail-work', limit: 100 }).items.map(item => item.sourceId)).toEqual([
        'm1',
        'm3',
        'm4',
        'm8',
        'm9',
    ]);
});

test('without a handled label the first sync takes everything in as new', async () => {
    const result = await syncGmail(api, db, { source: 'gmail', now: NOW });

    expect(result).toMatchObject({ added: 4 });
    expect(items().map(item => [item.sourceId, item.outcome, item.processedAt])).toEqual([
        ['m1', null, null],
        ['m3', null, null],
        ['m4', null, null],
        ['m8', null, null],
    ]);
});

test("an item's link is the one the source makes from its thread", async () => {
    await syncGmail(api, db, {
        source: 'gmail',
        now: NOW,
        link: thread => `https://mail.google.com/mail/u/1/#all/${thread}`,
    });

    expect(items()[0]?.link).toBe('https://mail.google.com/mail/u/1/#all/t1');
});
