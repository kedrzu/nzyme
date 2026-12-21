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
import type { LedgerDeferralHandler, LedgerExpiryDecision } from './LedgerDeferralHandler.js';
import { defineLedgerDeferralHandler } from './LedgerDeferralHandler.js';
import { LedgerDeferrals } from './LedgerDeferrals.js';
import { LedgerItems } from './LedgerItems.js';
import { formatDeferralActions } from './utils/deferralActions.js';

const HAPPENED = new Date(2026, 11, 1, 10);
const NOW = new Date(2026, 11, 21, 8);

/** The mailbox the handler acts through: what it says of each thread, the plans it shows, and what was done. */
interface FakeMailbox {
    /** A thread not named here is one to act on. */
    states: Map<string, LedgerExpiryDecision | Error>;
    log: string[];
    /** How many times the handler was set up, as signing in would be. */
    opened: number;
}

const Mailbox = defineInterface<FakeMailbox>({ name: 'Mailbox' });

/** Acts on the source `mail`, by what the mailbox says of its thread. */
const MailHandler = defineLedgerDeferralHandler({
    name: 'MailHandler',
    source: 'mail',
    actions: {
        move: { description: 'the mail is moved there', argument: 'folder' },
        archive: { description: 'the mail leaves the inbox' },
    },
    deps: { mailbox: Mailbox },
    setup({ mailbox }) {
        mailbox.opened++;
        return {
            decide({ item }) {
                const state = mailbox.states.get(item.place) ?? { result: 'act', reason: 'as it was' };
                return state instanceof Error ? Promise.reject(state) : Promise.resolve(state);
            },
            perform({ item, actions }) {
                mailbox.log.push(`${item.place} done ${formatDeferralActions(actions)}`);
                return Promise.resolve();
            },
            showPlan(item, actions) {
                mailbox.log.push(`${item.place} shows ${formatDeferralActions(actions)}`);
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
    mailbox = { states: new Map(), log: [], opened: 0 };
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

test('expire does the actions of what is as it was, in order, and gives the rest back or closes it', async () => {
    storeItems('mail', 'mail', 'mail', 'mail', 'chat');
    expect(
        (await ledger('defer', '1', '2', '3', '--days', '7', '--then', 'move:Old', '--then', 'archive')).stdout,
    ).toBe(
        '1\t2026-12-08\tmove:Old, archive\tItem 1\n' +
            '2\t2026-12-08\tmove:Old, archive\tItem 2\n' +
            '3\t2026-12-08\tmove:Old, archive\tItem 3\n',
    );
    // One instance for the three items of the command, so what it caches for the first serves the others.
    expect(mailbox.opened).toBe(1);
    expect(mailbox.log).toHaveLength(3);
    // Acted on by its handler's word, but nothing was planned for it.
    await ledger('defer', '4', '--until', '2026-12-10');
    await ledger('defer', '5', '--until', '2026-12-21', '--note', 'answered?', '--then', 'review');
    mailbox.states.set('thread-2', { result: 'review', reason: 'starred' });
    mailbox.states.set('thread-3', { result: 'gone', reason: 'deleted already' });
    mailbox.log = [];

    const { exitCode, stdout } = await ledger('expire');

    expect(exitCode).toBe(0);
    expect(stdout.split('\n')).toEqual([
        '1\tdone\tmove:Old, archive\tas it was\tItem 1\t',
        '2\treview\tmove:Old, archive\tstarred\tItem 2\t',
        '3\tgone\tmove:Old, archive\tdeleted already\tItem 3\t',
        '4\treview\treview\tdeferred for review\tItem 4\t',
        '5\treview\treview\tnothing handles it\tItem 5\tanswered?',
        '',
    ]);
    expect(mailbox.log).toEqual([
        'thread-1 done move:Old, archive',
        'thread-2 shows review',
        'thread-3 shows review',
        'thread-4 shows review',
    ]);
    expect(newItemIds()).toEqual([2, 4, 5]);
    expect(openItemIds()).toEqual([]);
});

test('a dry run decides as of the day given, prints the actions and changes nothing', async () => {
    storeItems('mail', 'mail');
    await ledger('defer', '1', '--until', '2027-01-10', '--then', 'move:Old', '--then', 'archive');
    await ledger('defer', '2', '--until', '2027-01-11');
    mailbox.log = [];

    expect((await ledger('expire', '--dry-run')).stdout).toBe('');
    expect((await ledger('expire', '--dry-run', '--on', '2027-01-10')).stdout).toBe(
        '1\tdone\tmove:Old, archive\tas it was\tItem 1\t\n',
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
    await ledger('defer', '1', '--days', '7', '--then', 'archive');

    expect((await ledger('expire', '--dry-run', '--on', '2026-12-07')).stdout).toBe('');
    expect((await ledger('expire', '--dry-run', '--on', '2026-12-08')).stdout).toBe(
        '1\tdone\tarchive\tas it was\tItem 1\t\n',
    );
});

test('an item that fails stays deferred, the rest go on, and expire exits 1', async () => {
    storeItems('mail', 'mail');
    await ledger('defer', '1', '2', '--days', '7', '--then', 'archive');
    mailbox.states.set('thread-1', new Error('Quota exceeded\nat the mail service'));

    const { exitCode, stdout } = await ledger('expire');

    expect(exitCode).toBe(1);
    expect(stdout).toBe('1\tFAILED\tarchive\tQuota exceeded\tItem 1\t\n2\tdone\tarchive\tas it was\tItem 2\t\n');
    expect(openItemIds()).toEqual([1]);
});

test('the handler is not set up when no item of its source is involved', async () => {
    storeItems('chat', 'mail');
    await ledger('defer', '1', '--days', '7');
    await ledger('defer', '2', '--until', '2027-01-10', '--then', 'archive');
    mailbox.opened = 0;

    await ledger('deferred');
    expect((await ledger('expire')).stdout).toBe('1\treview\treview\tnothing handles it\tItem 1\t\n');
    expect(mailbox.opened).toBe(0);
});

test('deferring again replaces the actions, the day and the note', async () => {
    storeItems('mail');
    await ledger('defer', '1', '--days', '7', '--then', 'move: Clients/A: old mail ');
    expect((await ledger('deferred')).stdout).toBe('1\t2026-12-08\tmove:Clients/A: old mail\tmail\tItem 1\t\n');
    await ledger('defer', '1', '--until', '2027-01-10', '--note', 'answered?');

    expect((await ledger('deferred')).stdout).toBe('1\t2027-01-10\treview\tmail\tItem 1\tanswered?\n');
    expect(mailbox.log).toEqual(['thread-1 shows move:Clients/A: old mail', 'thread-1 shows review']);
});

test('nothing is written unless every item and option is valid', async () => {
    storeItems('mail', 'chat');

    const then = (...actions: string[]) => ['1', '--days', '7', ...actions.flatMap(action => ['--then', action])];
    const refused: [string[], string][] = [
        [
            ['1', '2', '--days', '7', '--then', 'archive'],
            'Cannot defer item 2 (chat): nothing handles it. It takes --then review.',
        ],
        [['1', '9', '--days', '7', '--then', 'archive'], 'No item with id: 9.'],
        [
            then('archive', 'burn'),
            'Cannot defer item 1 (mail): unknown action "burn". It takes --then move:<folder> | archive | review.',
        ],
        [then('toString'), 'unknown action "toString"'],
        [then('move'), '"move" needs an argument'],
        [then('move: '), '"move" needs an argument'],
        [then('archive:now'), '"archive" takes no argument'],
        [then('archive:'), '"archive" takes no argument'],
        [then('review', 'archive'), '--then review goes alone'],
        [then('review', 'review'), '--then review goes alone'],
        [then('review:'), '--then review goes alone'],
        [['1', '--then', 'archive'], 'Give either --until or --days'],
        [['1', '--until', '2027-01-10', '--days', '7'], 'Give either --until or --days'],
        [['1', '--until', '2027-02-30'], 'Invalid --until "2027-02-30"'],
        [['1', '--days', '0'], 'Invalid --days "0"'],
        [['1', '--days', '1.5'], 'Invalid --days "1.5"'],
        [['1', '--days', '9999999999'], 'Invalid --days "9999999999"'],
    ];
    for (const [args, message] of refused) {
        const { exitCode, stdout, stderr } = await ledger('defer', ...args);
        expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: '' });
        expect(stderr).toContain(message);
    }

    expect(mailbox.opened).toBe(0);
    expect(openItemIds()).toEqual([]);
});

test('stored actions the handler no longer knows are not done: the item comes back with that as the reason', async () => {
    storeItems('mail');
    await ledger('defer', '1', '--days', '7', '--then', 'archive', '--then', 'move:Old');
    mailbox.log = [];

    const { stdout } = await runWith([{ ...MailHandler, actions: { archive: { description: 'out' } } }], ['expire']);

    expect(stdout).toBe('1\treview\tarchive, move:Old\tunknown action "move"\tItem 1\t\n');
    expect(mailbox.log).toEqual(['thread-1 shows review']);
    expect(newItemIds()).toEqual([1]);
});

test('an item whose handler is gone comes back', async () => {
    storeItems('mail');
    await ledger('defer', '1', '--days', '7', '--then', 'archive');

    expect((await runWith([], ['expire'])).stdout).toBe('1\treview\tarchive\tnothing handles it\tItem 1\t\n');
    expect(newItemIds()).toEqual([1]);
});

test('help lists the actions of each handler', async () => {
    const { stdout } = await ledger('defer', '--help');
    expect(stdout).toContain('move:<folder> | archive | review');
    expect(stdout.replace(/\s+/g, ' ')).toContain('For mail: move:<folder>: the mail is moved there; archive: ');
    expect(mailbox.opened).toBe(0);
});

test('two handlers of one source, or an action named review, are refused', () => {
    const define = (...deferralHandlers: LedgerDeferralHandler[]) =>
        defineLedgerCommands({ sources: [], deferralHandlers });
    expect(() => define(MailHandler, MailHandler)).toThrow('Two deferral handlers act on "mail"');
    expect(() => define({ ...MailHandler, actions: { review: { description: 'read it' } } })).toThrow(
        'cannot name an action "review"',
    );
});

/** Runs `ledger …` with the mail handler, as one command run of the CLI. */
function ledger(...args: string[]) {
    return runWith([MailHandler], args);
}

function runWith(deferralHandlers: LedgerDeferralHandler[], args: string[]) {
    const container = openContainer();
    container.set(LedgerClock, () => NOW);
    container.set(Mailbox, mailbox);
    return runCommands({
        commands: defineLedgerCommands({ sources: [], deferralHandlers }),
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
