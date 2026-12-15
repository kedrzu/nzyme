import { expect, test } from 'bun:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LockLostError } from './lock.js';
import { StateStore } from './StateStore.js';

test('a save after another process took the lock over throws and leaves that process’s state alone', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'linear-docs-state-'));
    const store = new StateStore(dir);
    const lock = await store.tryLock();
    const state = await store.load();
    await store.save(state);

    // Another process judged the lock stale, took it over and saved its own state.
    await writeFile(store.lockPath, `${process.pid} ${Date.now()} other`);
    await writeFile(join(dir, 'state.json'), JSON.stringify({ ...state, lastPullAt: 'theirs' }));

    await expect(store.save({ ...state, lastPullAt: 'mine' })).rejects.toBeInstanceOf(LockLostError);
    expect(await readFile(join(dir, 'state.json'), 'utf8')).toContain('theirs');
    await lock?.release();
    expect(await readFile(store.lockPath, 'utf8')).toContain('other');
});
