import debounce from 'lodash-es/debounce.js';
import { nextTick, onMounted, onUnmounted, ref, shallowRef, toRaw, watch } from 'vue';
import type { Ref } from 'vue';

import { identity } from '@nzyme/utils/functions/identity.js';

/**
 * A reactive reference that synchronizes its value with browser storage (localStorage or sessionStorage).
 * Provides methods to control synchronization, reload data, and clear values.
 *
 * @template T The type of value stored in the ref and browser storage
 */
export interface StorageRef<T> extends Ref<T> {
    /**
     * Reloads the value from storage, overwriting the current value in the ref.
     * This is useful when you want to discard local changes and restore the stored value.
     */
    reload(): void;

    /**
     * Starts listening for storage events to sync changes across browser tabs.
     * When the value changes in another tab, this ref will be updated automatically.
     */
    startSync(): void;

    /**
     * Stops listening for storage events.
     * Changes in other tabs will no longer affect this ref.
     */
    stopSync(): void;

    /**
     * Explicitly saves the current value to storage.
     * This is usually not needed as values are automatically saved when changed.
     */
    save(): void;

    /**
     * Clears the value, setting it back to the default value (or null if no default).
     * Also removes the value from storage.
     */
    clear(): void;
}

/**
 * The part of the Web Storage API a storage ref uses — lets a caller supply its own storage
 * (an injected wrapper, an in-memory one in tests) instead of the browser globals.
 */
export type StorageLike = Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>;

/**
 * Configuration options for creating a storage ref.
 */
export type StorageRefOptions = {
    /**
     * Debounce time in milliseconds for saving changes to storage.
     * Useful to prevent too frequent storage updates when the value changes rapidly.
     */
    debounce?: number;

    /**
     * Whether to deeply watch object values for changes.
     * When true, nested object changes will trigger storage updates.
     */
    deep?: boolean;

    /**
     * The key under which to store the value in storage.
     * This must be unique within your application.
     */
    key: string;

    /**
     * Which storage to use:
     * - 'local': localStorage (persists across browser restarts)
     * - 'session': sessionStorage (cleared when browser is closed)
     * - a {@link StorageLike} object: read and written as is, the globals are never touched.
     *   Cross-tab sync matches `storage` events by `storageArea`, so it reacts only when the object
     *   is a real `Storage`; otherwise call `reload()` yourself.
     */
    storage?: 'local' | 'session' | StorageLike;

    /**
     * When to sync changes across browser tabs:
     * - 'always': Start syncing immediately
     * - 'when-mounted': Only sync while component is mounted
     */
    sync?: 'always' | 'when-mounted';
};

/**
 * Options for storing values with custom serialization/deserialization.
 */
export type StorageRefOptionsCustom<T> = StorageRefOptions & {
    /**
     * Function to convert stored string back to value of type T.
     */
    deserialize: (value: string) => T;
    json?: false;
    /**
     * Function to convert value of type T to string for storage.
     */
    serialize: (value: T) => string;
};

/**
 * Options for providing a default value.
 */
type StorageRefDefault<T> = {
    /**
     * Function that returns the default value when storage is empty.
     */
    default: () => T;
};

/**
 * Options for refs without a default value (will use null).
 */
type StorageRefNoDefault = {
    /**
     * No default value provided - will use null.
     */
    default?: undefined;
};

/**
 * Options for storing raw string values without serialization.
 */
type StorageRefOptionsRaw = StorageRefOptions & {
    deserialize?: undefined;
    json?: false;
    serialize?: undefined;
};

/**
 * Options for storing JSON-serializable values.
 */
type StorageRefOptionsJson = StorageRefOptions & {
    deserialize?: undefined;
    /**
     * When true, uses JSON.stringify/parse for serialization.
     */
    json: true;
    serialize?: undefined;
};

/**
 * Creates a ref that synchronizes with browser storage for string values.
 * @param options Configuration with default value and raw storage
 */
export function storageRef(options: StorageRefDefault<string> & StorageRefOptionsRaw): StorageRef<string>;
/**
 * Creates a ref that synchronizes with browser storage for string values.
 * @param options Configuration without default value and raw storage
 */
export function storageRef(options: StorageRefNoDefault & StorageRefOptionsRaw): StorageRef<string | null>;
/**
 * Creates a ref that synchronizes with browser storage using JSON serialization.
 * @param options Configuration with default value and JSON serialization
 */
export function storageRef<T>(options: StorageRefDefault<T> & StorageRefOptionsJson): StorageRef<T>;
/**
 * Creates a ref that synchronizes with browser storage using JSON serialization.
 * @param options Configuration without default value and JSON serialization
 */
export function storageRef<T>(options: StorageRefNoDefault & StorageRefOptionsJson): StorageRef<T | null>;
/**
 * Creates a ref that synchronizes with browser storage using custom serialization.
 * @param options Configuration with custom serialization
 */
export function storageRef<T>(options: StorageRefOptionsCustom<T>): StorageRef<T | null>;
/**
 * Creates a ref that synchronizes with browser storage using custom serialization.
 * @param options Configuration with default value and custom serialization
 */
export function storageRef<T>(options: StorageRefDefault<T> & StorageRefOptionsCustom<T>): StorageRef<T>;
/**
 * Creates a reactive reference that automatically synchronizes its value with browser storage.
 *
 * Features:
 * - Automatic synchronization with localStorage or sessionStorage
 * - Optional cross-tab synchronization
 * - Configurable serialization (raw, JSON, or custom)
 * - Default values
 * - Deep watching for nested objects
 * - Debounced storage updates
 *
 * @template T The type of value to store
 * @param options Configuration options for the storage ref
 * @returns A StorageRef instance
 *
 * @example
 * ```ts
 * // Simple string storage
 * const name = storageRef({
 *   key: 'user-name',
 *   storage: 'local',
 *   default: () => ''
 * });
 *
 * // JSON storage with cross-tab sync
 * const settings = storageRef({
 *   key: 'app-settings',
 *   storage: 'local',
 *   json: true,
 *   sync: 'always',
 *   default: () => ({ theme: 'light', fontSize: 14 })
 * });
 *
 * // Custom serialization
 * const date = storageRef({
 *   key: 'selected-date',
 *   storage: 'local',
 *   serialize: (date: Date) => date.toISOString(),
 *   deserialize: (str: string) => new Date(str)
 * });
 * ```
 */
export function storageRef<T>(
    options: Partial<StorageRefDefault<T>> &
        (StorageRefOptionsCustom<T> | StorageRefOptionsJson | StorageRefOptionsRaw),
): StorageRef<T | null> {
    const key = options.key;
    const serialize = options.serialize ?? (options.json ? JSON.stringify : identity);
    const deserialize = options.deserialize ?? ((options.json ? JSON.parse : identity) as (value: string) => T);
    const storage = getStorage(options.storage);

    const variable = (options.deep ? ref<T | null>(read()) : shallowRef<T | null>(read())) as StorageRef<T | null>;

    const debouncedWrite = options.debounce ? debounce(write, options.debounce) : undefined;
    const scheduleWrite = debouncedWrite ?? write;

    // The value that just came from storage: the change it causes must not be written back.
    let received: { value: T | null } | undefined;
    watch(variable, onChange, { deep: options.deep });

    variable.reload = reload;
    variable.startSync = startSync;
    variable.stopSync = stopSync;
    variable.save = save;
    variable.clear = clear;

    if (options.sync && storage) {
        if (options.sync === 'always') {
            startSync();
        } else if (options.sync === 'when-mounted') {
            onMounted(startSync);
            onUnmounted(stopSync);
        }
    }

    return variable;

    function reload(): T {
        debouncedWrite?.cancel();
        const value = read();
        updateNoWrite(value);
        return value;
    }

    function read() {
        if (!storage) {
            return getDefault();
        }

        const item = storage.getItem(key);
        if (!item) {
            return getDefault();
        }

        return deserialize(item);
    }

    function updateNoWrite(value: T) {
        received = { value: toRaw(value) };
        variable.value = value;

        // No watcher runs when the ref ends the tick at the value it had, and a value remembered past
        // the tick would swallow this tab's own change to it.
        void nextTick(() => {
            received = undefined;
        });
    }

    function onChange(value: T | null) {
        const isReceived = received !== undefined && Object.is(toRaw(value), received.value);
        received = undefined;

        if (!isReceived) {
            scheduleWrite(value);
        }
    }

    function write(value: T | null) {
        if (!storage) {
            return;
        }

        if (value == null) {
            storage.removeItem(key);
        } else {
            storage.setItem(key, serialize(value));
        }
    }

    function startSync() {
        window.addEventListener('storage', sync);
    }

    function stopSync() {
        window.removeEventListener('storage', sync);
    }

    function sync(event: StorageEvent) {
        if (event.storageArea === storage && event.key === key) {
            const value = event.newValue ? deserialize(event.newValue) : getDefault();
            updateNoWrite(value);
        }
    }

    function getDefault() {
        if (options.default) {
            return options.default();
        }

        return null as T;
    }

    function save() {
        debouncedWrite?.cancel();
        write(variable.value);
    }

    function clear() {
        const value = getDefault();
        variable.value = value;
        // The ref may already hold the default while storage has an entry this tab cannot read.
        scheduleWrite(value);
    }
}

function getStorage(storage: 'local' | 'session' | StorageLike | undefined): StorageLike | null {
    if (typeof storage === 'object') {
        return storage;
    } else if (storage === 'session' && typeof sessionStorage !== 'undefined') {
        return sessionStorage;
    } else if (typeof localStorage !== 'undefined') {
        return localStorage;
    }

    return null;
}
