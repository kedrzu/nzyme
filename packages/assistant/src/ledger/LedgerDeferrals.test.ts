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
    deferrals.defer({ itemId, until: DAY, note: null, at: HAPPENED });

    expect(deferrals.listExpired(new Date(DAY.getTime() - 1))).toEqual([]);
    expect(deferrals.listExpired(DAY).map(deferral => deferral.item.id)).toEqual([itemId]);

    deferrals.defer({ itemId, until: LATER, note: 'answered?', at: DAY });
    expect(deferrals.listExpired(DAY)).toEqual([]);
    expect(deferrals.listOpen()).toMatchObject([
        { item: { id: itemId, title: 'Item a' }, until: LATER, note: 'answered?', createdAt: DAY },
    ]);
});

test('review returns the item to the queue as new with its matters, another result leaves it processed', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const items = container.resolve(LedgerItems);
    const reviewed = storeProcessedItem('reviewed');
    const archived = storeProcessedItem('archived');
    items.link({ ids: [reviewed], matter: MATTER, at: HAPPENED });
    for (const itemId of [reviewed, archived]) {
        deferrals.defer({ itemId, until: DAY, note: null, at: HAPPENED });
    }

    const [first, second] = deferrals.listExpired(DAY);
    deferrals.finish({ id: first!.id, result: 'review', at: DAY });
    deferrals.finish({ id: second!.id, result: 'archive', at: DAY });

    expect(items.get(reviewed)).toMatchObject({
        item: { processedAt: null, outcome: null, outcomeLink: null, toldAt: null },
        matters: [MATTER],
    });
    expect(items.get(archived)?.item).toMatchObject({ processedAt: HAPPENED, outcome: 'archived', toldAt: HAPPENED });
    expect(deferrals.listOpen()).toEqual([]);

    // A closed deferral does not stand in the way of a new one.
    deferrals.defer({ itemId: reviewed, until: LATER, note: null, at: DAY });
    expect(deferrals.listOpen().map(deferral => deferral.item.id)).toEqual([reviewed]);
});

test('a deferral replaced meanwhile cannot be finished: the new day stands and the item stays processed', () => {
    const deferrals = container.resolve(LedgerDeferrals);
    const itemId = storeProcessedItem('a');
    deferrals.defer({ itemId, until: DAY, note: null, at: HAPPENED });
    const [stale] = deferrals.listExpired(DAY);
    deferrals.defer({ itemId, until: LATER, note: null, at: DAY });

    expect(() => deferrals.finish({ id: stale!.id, result: 'review', at: DAY })).toThrow('closed or replaced');
    expect(deferrals.listOpen()).toMatchObject([{ until: LATER, item: { outcome: 'archived' } }]);
});

function storeProcessedItem(name: string) {
    const items = container.resolve(LedgerItems);
    const { item } = items.record({
        source: 'mail',
        sourceId: name,
        place: `thread-${name}`,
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
