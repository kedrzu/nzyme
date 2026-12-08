import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCacheKey, EncodeCache } from './EncodeCache.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7);

let dir: string;

beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'encode-cache-'));
});

afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
});

async function mtime(path: string): Promise<number> {
    return (await stat(path)).mtimeMs;
}

async function setMtime(path: string, ms: number): Promise<void> {
    await utimes(path, ms / 1000, ms / 1000);
}

describe('EncodeCache.getOrCreate', () => {
    test('writes the encoded bytes under <dir>/v1/<name>.<key prefix>.<extension> and encodes once for a hit', async () => {
        const cache = new EncodeCache({ dir });
        let encodes = 0;
        const encode = () => {
            encodes++;
            return Promise.resolve(Buffer.from('bytes'));
        };

        const first = await cache.getOrCreate('abcdef', { name: 'photo-320', extension: 'webp' }, encode);
        const second = await cache.getOrCreate('abcdef', { name: 'photo-320', extension: 'webp' }, encode);

        expect(first).toBe(join(dir, 'v1', 'photo-320.abcdef.webp'));
        expect(second).toBe(first);
        expect(await readFile(first, 'utf8')).toBe('bytes');
        expect(encodes).toBe(1);
    });

    test('entries sharing a name but not a key are separate files', async () => {
        const cache = new EncodeCache({ dir });

        const before = await cache.getOrCreate('ab00', { name: 'hero-thumbnail', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('before the edit')),
        );
        const after = await cache.getOrCreate('ab11', { name: 'hero-thumbnail', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('after the edit')),
        );

        expect(after).not.toBe(before);
        expect(await readFile(after, 'utf8')).toBe('after the edit');
    });

    test('a reader never sees a partial file: the entry appears only once complete, and no temp file is left', async () => {
        const cache = new EncodeCache({ dir });
        const target = join(dir, 'v1', 'x.abcdef.webp');
        let release: () => void = () => {};
        const gate = new Promise<void>(resolve => {
            release = resolve;
        });

        const pending = cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, async () => {
            await gate;
            return Buffer.alloc(1024 * 1024, 1);
        });
        await Bun.sleep(20);
        expect(await Bun.file(target).exists()).toBe(false);

        release();
        await pending;
        expect((await readFile(target)).length).toBe(1024 * 1024);
        expect(await readdir(join(dir, 'v1'))).toEqual(['x.abcdef.webp']);
    });

    test('a failed encode leaves no entry and the next call encodes again', async () => {
        const cache = new EncodeCache({ dir });

        await expect(
            cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, () => Promise.reject(new Error('boom'))),
        ).rejects.toThrow('boom');

        const path = await cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('ok')),
        );
        expect(await readFile(path, 'utf8')).toBe('ok');
    });

    test('a hit refreshes mtime to now', async () => {
        const cache = new EncodeCache({ dir, now: () => NOW });
        const path = await cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('a')),
        );
        await setMtime(path, NOW - 20 * DAY);

        await cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('never')),
        );

        expect(Math.abs((await mtime(path)) - NOW)).toBeLessThan(1000);
    });

    test('identical concurrent requests encode once', async () => {
        const cache = new EncodeCache({ dir });
        let encodes = 0;
        const encode = async () => {
            encodes++;
            await Bun.sleep(20);
            return Buffer.from('a');
        };

        const paths = await Promise.all(
            [1, 2, 3, 4].map(() => cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, encode)),
        );

        expect(encodes).toBe(1);
        expect(new Set(paths).size).toBe(1);
    });

    test('different keys encode separately', async () => {
        const cache = new EncodeCache({ dir });
        let encodes = 0;
        const encode = () => {
            encodes++;
            return Promise.resolve(Buffer.from('a'));
        };

        await Promise.all([
            cache.getOrCreate('abcdef', { name: 'x', extension: 'webp' }, encode),
            cache.getOrCreate('abc123', { name: 'y', extension: 'webp' }, encode),
        ]);

        expect(encodes).toBe(2);
    });
});

describe('EncodeCache.sweep', () => {
    async function seed(cache: EncodeCache, key: string, name: string, ageDays: number): Promise<string> {
        const path = await cache.getOrCreate(key, { name, extension: 'webp' }, () => Promise.resolve(Buffer.from('a')));
        await setMtime(path, NOW - ageDays * DAY);
        return path;
    }

    test('deletes only entries unused for more than 30 days', async () => {
        const cache = new EncodeCache({ dir, now: () => NOW });
        const stale = await seed(cache, 'aa0000', 'stale', 31);
        const fresh = await seed(cache, 'bb0000', 'fresh', 29);

        await cache.sweep(NOW);

        expect(await Bun.file(stale).exists()).toBe(false);
        expect(await Bun.file(fresh).exists()).toBe(true);
    });

    test('ignores directories left in the cache root', async () => {
        const cache = new EncodeCache({ dir, now: () => NOW });
        const leftover = join(dir, 'v1', 'aa');
        await mkdir(leftover, { recursive: true });
        await setMtime(leftover, NOW - 40 * DAY);

        await cache.sweep(NOW);

        expect(await readdir(join(dir, 'v1'))).toContain('aa');
    });

    test('runs at most once per 24 hours', async () => {
        const cache = new EncodeCache({ dir, now: () => NOW });
        await cache.sweep(NOW);
        const stale = await seed(cache, 'aa0000', 'stale', 40);

        await cache.sweep(NOW + (23 * DAY) / 24);
        expect(await Bun.file(stale).exists()).toBe(true);

        await cache.sweep(NOW + (25 * DAY) / 24);
        expect(await Bun.file(stale).exists()).toBe(false);
    });

    test('a sweep of a missing cache directory just records the run', async () => {
        const cache = new EncodeCache({ dir: join(dir, 'missing'), now: () => NOW });

        await cache.sweep(NOW);

        expect(await Bun.file(join(dir, 'missing', 'v1', '.swept')).exists()).toBe(true);
    });

    test('keeps an old entry that a hit refreshed', async () => {
        const cache = new EncodeCache({ dir, now: () => NOW });
        const path = await seed(cache, 'aa0000', 'used', 60);
        await cache.getOrCreate('aa0000', { name: 'used', extension: 'webp' }, () =>
            Promise.resolve(Buffer.from('never')),
        );

        await cache.sweep(NOW);

        expect(await Bun.file(path).exists()).toBe(true);
    });
});

describe('createCacheKey', () => {
    const base = { source: Buffer.from('source'), options: { format: 'webp', width: 320 }, sharpVersion: '0.35.6' };

    test('is stable for equal inputs', () => {
        expect(createCacheKey(base)).toBe(createCacheKey({ ...base, options: { format: 'webp', width: 320 } }));
    });

    test.each([
        ['a source byte', { source: Buffer.from('sourcf') }],
        ['an option', { options: { format: 'webp', width: 321 } }],
        ['the sharp version', { sharpVersion: '0.35.7' }],
    ])('%s changes the key', (_name, change) => {
        expect(createCacheKey({ ...base, ...change })).not.toBe(createCacheKey(base));
    });
});
