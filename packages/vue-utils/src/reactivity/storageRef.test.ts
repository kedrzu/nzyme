import { afterAll, beforeAll, expect, test } from 'bun:test';
import { nextTick } from 'vue';

import { storageRef } from './storageRef.js';
import type { StorageLike, StorageRefOptions } from './storageRef.js';

type Settings = { size: number };

// `bun test` has no DOM: the ref only needs a target for `storage` events.
beforeAll(() => {
    Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
});

afterAll(() => {
    Reflect.deleteProperty(globalThis, 'window');
});

test('returns the default when the given storage is empty', () => {
    const storage = createMapStorage();

    const value = storageRef({ key: 'theme', storage, default: () => 'light' });

    expect(value.value).toBe('light');
});

test('reads the initial value from the given storage', () => {
    const storage = createMapStorage({ settings: '{"size":14}' });

    const value = storageRef<{ size: number }>({ key: 'settings', storage, json: true });

    expect(value.value).toEqual({ size: 14 });
});

test('writes changes to the given storage', async () => {
    const storage = createMapStorage();
    const value = storageRef<{ size: number }>({ key: 'settings', storage, json: true });

    value.value = { size: 16 };
    await nextTick();

    expect(storage.getItem('settings')).toBe('{"size":16}');
});

test('reload picks up a value written to the given storage elsewhere', () => {
    const storage = createMapStorage({ theme: 'light' });
    const value = storageRef({ key: 'theme', storage });

    storage.setItem('theme', 'dark');
    value.reload();

    expect(value.value).toBe('dark');
});

test('clear restores the default and removes the key from the given storage', async () => {
    const storage = createMapStorage({ theme: 'dark' });
    const value = storageRef({ key: 'theme', storage });

    value.clear();
    await nextTick();

    expect(value.value).toBeNull();
    expect(storage.getItem('theme')).toBeNull();
});

test("keeps using the global localStorage when storage is 'local' or omitted", async () => {
    const global = createMapStorage({ theme: 'dark' });
    Object.defineProperty(globalThis, 'localStorage', { value: global, configurable: true });

    try {
        const explicit = storageRef({ key: 'theme', storage: 'local' });
        const implicit = storageRef({ key: 'size' });

        implicit.value = '16';
        await nextTick();

        expect(explicit.value).toBe('dark');
        expect(global.getItem('size')).toBe('16');
    } finally {
        Reflect.deleteProperty(globalThis, 'localStorage');
    }
});

test.each<{ name: string; initial: Record<string, string> }>([
    { name: 'held a value', initial: { settings: '{"size":14}' } },
    { name: 'was empty', initial: {} },
])("keeps another tab's entry it cannot read when this tab $name", async ({ initial }) => {
    const storage = createMapStorage(initial);
    const value = createSettings(storage);

    writeInOtherTab(storage, 'settings', 'v2:16');
    await nextTick();

    expect(value.value).toBeNull();
    expect(storage.getItem('settings')).toBe('v2:16');
});

test("keeps another tab's entry it cannot read when falling back to a primitive default", async () => {
    const storage = createMapStorage({ size: '14' });
    const value = storageRef<number>({
        key: 'size',
        storage,
        sync: 'always',
        serialize: String,
        deserialize: item => (item.startsWith('v2:') ? 10 : Number(item)),
        default: () => 10,
    });

    writeInOtherTab(storage, 'size', 'v2:16');
    await nextTick();

    expect(value.value).toBe(10);
    expect(storage.getItem('size')).toBe('v2:16');
});

test('reload keeps an entry it cannot read', async () => {
    const storage = createMapStorage({ settings: '{"size":14}' });
    const value = createSettings(storage);

    storage.setItem('settings', 'v2:16');
    value.reload();
    await nextTick();

    expect(value.value).toBeNull();
    expect(storage.getItem('settings')).toBe('v2:16');
});

test('saves an own change to a value received earlier without changing the ref', async () => {
    const storage = createMapStorage({ theme: 'light' });
    const value = storageRef({ key: 'theme', storage, sync: 'always' });

    // The received value equals the current one, so no watcher runs.
    writeInOtherTab(storage, 'theme', 'light');
    await nextTick();
    value.value = 'dark';
    await nextTick();
    value.value = 'light';
    await nextTick();

    expect(storage.getItem('theme')).toBe('light');
});

test('saves an own change to a received value that was replaced before the watcher ran', async () => {
    const storage = createMapStorage({ theme: 'light' });
    const value = storageRef({ key: 'theme', storage, sync: 'always' });

    // Back at the old value within one tick, so no watcher runs.
    writeInOtherTab(storage, 'theme', 'dark');
    value.value = 'light';
    await nextTick();
    storage.setItem('theme', 'light');
    value.value = 'dark';
    await nextTick();

    expect(storage.getItem('theme')).toBe('dark');
});

test('does not write a received object back but saves later in-place changes of it when deep', async () => {
    const storage = createMapStorage();
    const value = createSettings(storage, { deep: true });

    // Formatted differently than this tab would write it, so a write back is visible.
    writeInOtherTab(storage, 'settings', '{ "size": 16 }');
    await nextTick();
    expect(value.value).toEqual({ size: 16 });
    expect(storage.getItem('settings')).toBe('{ "size": 16 }');

    value.value!.size = 18;
    await nextTick();
    expect(storage.getItem('settings')).toBe('{"size":18}');
});

test('saves an own change made right after a received one when debounced', async () => {
    const storage = createMapStorage();
    const value = createSettings(storage, { debounce: 5 });

    writeInOtherTab(storage, 'settings', '{"size":16}');
    value.value = { size: 18 };
    await Bun.sleep(30);

    expect(storage.getItem('settings')).toBe('{"size":18}');
});

test('a received value does not drop a pending debounced write', async () => {
    const storage = createMapStorage();
    const value = createSettings(storage, { debounce: 5 });

    value.value = { size: 18 };
    await nextTick();
    writeInOtherTab(storage, 'settings', '{"size":16}');
    await Bun.sleep(30);

    expect(storage.getItem('settings')).toBe('{"size":18}');
});

test('reload discards a pending debounced write', async () => {
    const storage = createMapStorage({ settings: '{"size":14}' });
    const value = createSettings(storage, { debounce: 5 });

    value.value = { size: 18 };
    await nextTick();
    value.reload();
    await Bun.sleep(30);

    expect(value.value).toEqual({ size: 14 });
    expect(storage.getItem('settings')).toBe('{"size":14}');
});

test('save writes a received value and supersedes a pending debounced write', async () => {
    const storage = createMapStorage();
    const value = createSettings(storage, { debounce: 5 });

    value.value = { size: 18 };
    await nextTick();
    writeInOtherTab(storage, 'settings', '{ "size": 16 }');
    value.save();
    expect(storage.getItem('settings')).toBe('{"size":16}');

    await Bun.sleep(30);
    expect(storage.getItem('settings')).toBe('{"size":16}');
});

test("clear removes another tab's entry it cannot read", async () => {
    const storage = createMapStorage({ settings: '{"size":14}' });
    const value = createSettings(storage);

    writeInOtherTab(storage, 'settings', 'v2:16');
    await nextTick();
    value.clear();
    await nextTick();

    expect(storage.getItem('settings')).toBeNull();
});

test('falls back to the default without writing it when another tab removes the entry', async () => {
    const storage = createMapStorage({ theme: 'dark' });
    const value = storageRef({ key: 'theme', storage, sync: 'always', default: () => 'light' });

    writeInOtherTab(storage, 'theme', null);
    await nextTick();

    expect(value.value).toBe('light');
    expect(storage.getItem('theme')).toBeNull();
});

/** Settings as an old app version reads them: an entry in the newer `v2:` shape becomes `null`. */
function createSettings(storage: StorageLike, options: Pick<StorageRefOptions, 'debounce' | 'deep'> = {}) {
    return storageRef<Settings | null>({
        ...options,
        key: 'settings',
        storage,
        sync: 'always',
        serialize: value => JSON.stringify(value),
        deserialize: item => (item.startsWith('v2:') ? null : (JSON.parse(item) as Settings)),
    });
}

function writeInOtherTab(storage: StorageLike, key: string, item: string | null) {
    if (item === null) {
        storage.removeItem(key);
    } else {
        storage.setItem(key, item);
    }

    window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: item, storageArea: storage }));
}

function createMapStorage(initial: Record<string, string> = {}): StorageLike {
    const items = new Map(Object.entries(initial));

    return {
        getItem: key => items.get(key) ?? null,
        setItem: (key, value) => {
            items.set(key, value);
        },
        removeItem: key => {
            items.delete(key);
        },
    };
}
