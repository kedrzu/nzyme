import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import { defineInterface } from '@nzyme/ioc/Interface.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';

import { defineLedgerCommands } from './defineLedgerCommands.js';
import { LedgerClock } from './LedgerClock.js';
import { LedgerDatabasePath } from './LedgerDatabase.js';
import type { LedgerDeferralHandler } from './LedgerDeferralHandler.js';
import { defineLedgerDeferralHandler } from './LedgerDeferralHandler.js';
import { LedgerDeferrals } from './LedgerDeferrals.js';
import { LedgerItems } from './LedgerItems.js';

const HAPPENED = new Date(2026, 11, 1, 10);
const NOW = new Date(2026, 11, 21, 8);

/** The mailbox the handler acts through: each thread's label, and what was done to it. */
interface FakeMailbox {
    labels: Map<string, string>;
    log: string[];
    /** How many times the handler was set up, as signing in would be. */
    opened: number;
}

const Mailbox = defineInterface<FakeMailbox>({ name: 'Mailbox' });

/** Acts on mail by its thread's label; a thread labelled `broken` cannot be read, one without a label is reviewed. */
const MailHandler = defineLedgerDeferralHandler({
    name: 'MailHandler',
    actions: { trash: 'the mail goes to the Trash', archive: 'the mail leaves the inbox' },
    covers: item => item.source === 'mail',
    deps: { mailbox: Mailbox },
    setup({ mailbox }) {
        mailbox.opened++;
        return {
            choose(item, action) {
                if (action) {
                    mailbox.labels.set(item.place, action);
                } else {
                    mailbox.labels.delete(item.place);
                }
                return Promise.resolve();
            },
            decide({ item }) {
                const label = mailbox.labels.get(item.place);
                switch (label) {
                    case 'trash':
                    case 'archive':
                        return Promise.resolve({ result: label, reason: `labelled ${label}` });
                    case 'deleted':
                        return Promise.resolve({ result: 'gone', reason: 'deleted already' });
                    case 'broken':
                        return Promise.reject(new Error('Quota exceeded\nat the mail service'));
                    default:
                        return Promise.resolve({ result: 'review', reason: 'no label' });
                }
            },
            perform({ item }, action) {
                mailbox.log.push(`${action} ${item.place}`);
                return Promise.resolve();
            },
        };
    },
});

let dir: string;
let path: string;
let mailbox: FakeMailbox;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-defer-cli-'));
    path = join(dir, 'ledger.sqlite');
    mailbox = { labels: new Map(), log: [], opened: 0 };
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

test('expire does what each item is labelled for now, and reviews one whose label was removed', async () => {
    storeItems('mail', 'mail', 'mail', 'mail', 'chat');
    expect((await ledger('defer', '1', '2', '3', '--days', '7', '--then', 'trash')).stdout).toBe(
        '1\t2026-12-08\ttrash\tItem 1\n2\t2026-12-08\ttrash\tItem 2\n3\t2026-12-08\ttrash\tItem 3\n',
    );
    // One instance for the three items of the command, so what it caches for the first serves the others.
    expect(mailbox.opened).toBe(1);
    await ledger('defer', '4', '--until', '2026-12-10', '--then', 'archive');
    await ledger('defer', '5', '--until', '2026-12-21', '--note', 'answered?');
    mailbox.labels.delete('thread-2');
    mailbox.labels.set('thread-3', 'deleted');

    const { exitCode, stdout } = await ledger('expire');

    expect(exitCode).toBe(0);
    expect(stdout.split('\n')).toEqual([
        '1\ttrash\tlabelled trash\tItem 1\t',
        '2\treview\tno label\tItem 2\t',
        '3\tgone\tdeleted already\tItem 3\t',
        '4\tarchive\tlabelled archive\tItem 4\t',
        '5\treview\tnothing handles it\tItem 5\tanswered?',
        '',
    ]);
    expect(mailbox.log).toEqual(['trash thread-1', 'archive thread-4']);
    expect(newItemIds()).toEqual([2, 5]);
    expect(openItemIds()).toEqual([]);
});

test('a dry run decides as of the day given and changes nothing', async () => {
    storeItems('mail', 'mail');
    await ledger('defer', '1', '--until', '2027-01-10', '--then', 'trash');
    await ledger('defer', '2', '--until', '2027-01-11');

    expect((await ledger('expire', '--dry-run')).stdout).toBe('');
    expect((await ledger('expire', '--dry-run', '--on', '2027-01-10')).stdout).toBe(
        '1\ttrash\tlabelled trash\tItem 1\t\n',
    );
    expect(await ledger('expire', '--on', '2027-01-10')).toMatchObject({
        exitCode: 1,
        stderr: '--on goes only with --dry-run\n',
    });

    expect(mailbox.log).toEqual([]);
    expect(openItemIds()).toEqual([1, 2]);
    expect(newItemIds()).toEqual([]);
});

test('--days counts calendar days, so the item is due from the start of the day it is listed under', async () => {
    storeItems('mail');
    await ledger('defer', '1', '--days', '7', '--then', 'trash');

    expect((await ledger('expire', '--dry-run', '--on', '2026-12-07')).stdout).toBe('');
    expect((await ledger('expire', '--dry-run', '--on', '2026-12-08')).stdout).toBe(
        '1\ttrash\tlabelled trash\tItem 1\t\n',
    );
});

test('an item that fails stays deferred, the rest go on, and expire exits 1', async () => {
    storeItems('mail', 'mail');
    await ledger('defer', '1', '2', '--days', '7', '--then', 'trash');
    mailbox.labels.set('thread-1', 'broken');

    const { exitCode, stdout } = await ledger('expire');

    expect(exitCode).toBe(1);
    expect(stdout).toBe('1\tFAILED\tQuota exceeded\tItem 1\t\n2\ttrash\tlabelled trash\tItem 2\t\n');
    expect(openItemIds()).toEqual([1]);
});

test('the handler is not set up when no item it covers is involved', async () => {
    storeItems('chat', 'mail');
    await ledger('defer', '1', '--days', '7');
    await ledger('defer', '2', '--until', '2027-01-10', '--then', 'trash');
    mailbox.opened = 0;

    await ledger('deferred');
    expect((await ledger('expire')).stdout).toBe('1\treview\tnothing handles it\tItem 1\t\n');
    expect(mailbox.opened).toBe(0);
});

test('deferring again with review clears the action chosen before, and lists the new day', async () => {
    storeItems('mail');
    await ledger('defer', '1', '--days', '7', '--then', 'trash');
    await ledger('defer', '1', '--until', '2027-01-10', '--note', 'answered?');

    expect(mailbox.labels.size).toBe(0);
    expect((await ledger('deferred')).stdout).toBe('1\t2027-01-10\tmail\tItem 1\tanswered?\n');
});

test('nothing is written unless every item and option is valid', async () => {
    storeItems('mail', 'chat');

    const refused = [
        [['1', '2', '--days', '7', '--then', 'trash'], 'Item 2 (chat) can only be deferred --then review.'],
        [['1', '9', '--days', '7', '--then', 'trash'], 'No item with id: 9.'],
        [['1', '--days', '7', '--then', 'burn'], 'Invalid --then "burn": one of trash, archive, review'],
        [['1', '--then', 'trash'], 'Give either --until or --days'],
        [['1', '--until', '2027-01-10', '--days', '7'], 'Give either --until or --days'],
        [['1', '--until', '2027-02-30'], 'Invalid --until "2027-02-30"'],
        [['1', '--days', '0'], 'Invalid --days "0"'],
        [['1', '--days', '1.5'], 'Invalid --days "1.5"'],
        [['1', '--days', '9999999999'], 'Invalid --days "9999999999"'],
    ] as const;
    for (const [args, message] of refused) {
        const { exitCode, stdout, stderr } = await ledger('defer', ...args);
        expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: '' });
        expect(stderr).toContain(message);
    }

    expect(mailbox.opened).toBe(0);
    expect(openItemIds()).toEqual([]);
});

test('without a handler, --then takes only review and every expired item comes back', async () => {
    storeItems('mail');
    const run = (...args: string[]) => runWith(undefined, args);

    expect((await run('defer', '1', '--days', '7', '--then', 'trash')).stderr).toBe(
        'Invalid --then "trash": one of review\n',
    );
    await run('defer', '1', '--days', '7');
    expect((await run('expire')).stdout).toBe('1\treview\tnothing handles it\tItem 1\t\n');
    expect(newItemIds()).toEqual([1]);
});

test('help lists the actions of the handler, and one named review is refused', async () => {
    expect((await ledger('defer', '--help')).stdout).toContain('trash | archive | review');
    expect(() =>
        defineLedgerCommands({ sources: [], deferralHandler: { ...MailHandler, actions: { review: 'read it' } } }),
    ).toThrow('cannot name an action "review"');
});

/** Runs `ledger …` with the mail handler, as one command run of the CLI. */
function ledger(...args: string[]) {
    return runWith(MailHandler, args);
}

function runWith(deferralHandler: LedgerDeferralHandler | undefined, args: string[]) {
    const container = openContainer();
    container.set(LedgerClock, () => NOW);
    container.set(Mailbox, mailbox);
    return runCommands({
        commands: defineLedgerCommands({ sources: [], deferralHandler }),
        args: ['ledger', ...args],
        container,
    });
}

/** A container on this test's ledger file. */
function openContainer() {
    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, path);
    return container;
}

/** Stores one processed item per source given, their ids 1, 2, 3… and each in a thread of its own. */
function storeItems(...sources: string[]) {
    const items = openContainer().resolve(LedgerItems);
    for (const [index, source] of sources.entries()) {
        const n = index + 1;
        items.insert([
            {
                source,
                sourceId: `message-${n}`,
                place: `thread-${n}`,
                placeName: `Thread ${n}`,
                title: `Item ${n}`,
                happenedAt: HAPPENED,
                syncedAt: HAPPENED,
                processedAt: HAPPENED,
                outcome: 'nothing',
                toldAt: HAPPENED,
            },
        ]);
    }
}

function newItemIds() {
    const { items } = openContainer().resolve(LedgerItems).list({ state: 'new', limit: 10 });
    return items.map(item => item.id);
}

function openItemIds() {
    return openContainer()
        .resolve(LedgerDeferrals)
        .listOpen()
        .map(deferral => deferral.item.id);
}
