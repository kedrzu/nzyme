import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { Container } from '@nzyme/ioc/Container.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';

import { LedgerDatabase, LedgerDatabasePath } from './LedgerDatabase.js';
import { LedgerDeferrals } from './LedgerDeferrals.js';
import { LedgerItems } from './LedgerItems.js';

const HAPPENED = new Date('2026-12-01T10:00:00Z');
const DAY = new Date('2026-12-08T00:00:00Z');
const LATER = new Date('2027-01-10T00:00:00Z');
const ARCHIVE = [{ name: 'archive', argument: null }];
const MATTER = 'https://docs.example/doc/pilot';

let dir: string;
let container: Container;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-deferrals-'));
    ({ container } = createTestContainer());
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
});

afterEach(() => {
    container.resolve(LedgerDatabase).$client.close();
    rmSync(dir, { recursive: true, force: true });
});

test('an item expires at its very moment and not before, and deferring it again replaces the day', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const itemId = storeProcessedItem('a');
    deferrals.defer({ itemId, until: DAY, note: null, actions: [], at: HAPPENED });

    expect(deferrals.listExpired(new Date(DAY.getTime() - 1))).toEqual([]);
    expect(deferrals.listExpired(DAY).map(deferral => deferral.item.id)).toEqual([itemId]);

    deferrals.defer({ itemId, until: LATER, note: 'answered?', actions: ARCHIVE, at: DAY });
    expect(deferrals.listExpired(DAY)).toEqual([]);
    expect(deferrals.listOpen()).toMatchObject([
        { item: { id: itemId, title: 'Item a' }, until: LATER, note: 'answered?', actions: ARCHIVE, createdAt: DAY },
    ]);
});

test('review returns the item to the queue as new with its matters, done leaves it processed', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const items = container.resolve(LedgerItems);
    const reviewed = storeProcessedItem('reviewed');
    const archived = storeProcessedItem('archived');
    items.link({ ids: [reviewed], matter: MATTER, at: HAPPENED });
    for (const itemId of [reviewed, archived]) {
        deferrals.defer({ itemId, until: DAY, note: null, actions: [], at: HAPPENED });
    }

    const [first, second] = deferrals.listExpired(DAY);
    deferrals.finish({ id: first!.id, result: 'review', at: DAY });
    deferrals.finish({ id: second!.id, result: 'done', at: DAY });

    expect(items.get(reviewed)).toMatchObject({
        item: { processedAt: null, outcome: null, outcomeLink: null, toldAt: null },
        matters: [MATTER],
    });
    expect(items.get(archived)?.item).toMatchObject({ processedAt: HAPPENED, outcome: 'archived', toldAt: HAPPENED });
    expect(deferrals.listOpen()).toEqual([]);

    // A closed deferral does not stand in the way of a new one.
    deferrals.defer({ itemId: reviewed, until: LATER, note: null, actions: [], at: DAY });
    expect(deferrals.listOpen().map(deferral => deferral.item.id)).toEqual([reviewed]);
});

test('a deferral replaced meanwhile cannot be finished: the new day stands and the item stays processed', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const itemId = storeProcessedItem('a');
    deferrals.defer({ itemId, until: DAY, note: null, actions: [], at: HAPPENED });
    const [stale] = deferrals.listExpired(DAY);
    deferrals.defer({ itemId, until: LATER, note: null, actions: [], at: DAY });

    expect(() => deferrals.finish({ id: stale!.id, result: 'review', at: DAY })).toThrow('closed or replaced');
    expect(deferrals.listOpen()).toMatchObject([{ until: LATER, item: { outcome: 'archived' } }]);
});

test('only a sibling with actions of its own accounts for its message, by its latest deferral', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const day = new Date(2026, 11, 8, 9);
    const evening = new Date(2026, 11, 8, 20);
    const defer = ({ itemId, until, actions = ARCHIVE }: DeferOptions) =>
        deferrals.defer({ itemId, until, note: null, actions, at: HAPPENED });
    const close = (itemId: number, result: 'done' | 'review') => {
        const deferral = deferrals.listOpen().find(open => open.item.id === itemId);
        deferrals.finish({ id: deferral!.id, result, at: DAY });
    };
    const store = (name: string, place = 'thread') => storeProcessedItem(name, place);

    defer({ itemId: store('own'), until: day });
    defer({ itemId: store('same day, later hour'), until: evening });
    const done = store('done');
    defer({ itemId: done, until: day });
    close(done, 'done');

    const reviewed = store('reviewed');
    defer({ itemId: reviewed, until: day });
    close(reviewed, 'review');
    const again = store('done, then deferred for review');
    defer({ itemId: again, until: day });
    close(again, 'done');
    defer({ itemId: again, until: day, actions: [] });
    defer({ itemId: store('no actions'), until: day, actions: [] });
    defer({ itemId: store('next day'), until: new Date(2026, 11, 9) });
    defer({ itemId: store('another thread', 'elsewhere'), until: day });
    store('never deferred');

    const own = deferrals.listOpen().find(deferral => deferral.item.sourceId === 'own')!;
    expect(deferrals.listPlannedSiblings(own).map(item => item.sourceId)).toEqual(['same day, later hour', 'done']);
});

interface DeferOptions {
    itemId: number;
    until: Date;
    /** Defaults to archiving. */
    actions?: typeof ARCHIVE;
}

function storeProcessedItem(name: string, place = `thread-${name}`) {
    const items = container.resolve(LedgerItems);
    const { item } = items.record({
        source: 'mail',
        sourceId: name,
        place,
        placeName: name,
        title: `Item ${name}`,
        happenedAt: HAPPENED,
        syncedAt: HAPPENED,
    });
    items.markProcessed([item.id], {
        outcome: 'archived',
        outcomeLink: 'https://tracker.example/task/1',
        told: true,
        at: HAPPENED,
    });
    return item.id;
}
