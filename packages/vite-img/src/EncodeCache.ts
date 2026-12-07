import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rmdir, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

/** Bumped when the cache layout or the key derivation changes; part of the directory name and of every key. */
const FORMAT_VERSION = 1;
/** Hex characters of the key in a file name: 64 bits, so names sharing a shard and a readable name never collide. */
const FILE_KEY_LENGTH = 16;
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MAX_UNUSED_MS = 30 * 24 * 60 * 60 * 1000;
const SWEPT_MARKER = '.swept';

export interface CacheKeyParts {
    /** The source file's bytes. */
    source: Uint8Array;
    /** Everything that shapes the encoded output besides the source: format, width, quality, … */
    options: unknown;
    /** `sharp.versions` — another encoder build may encode differently. */
    sharpVersion: string;
}

/**
 * Derives the cache key of one encoded variant: any changed source byte, option or sharp version gives another key.
 *
 * @returns A hex sha256.
 * @util
 */
export function createCacheKey({ source, options, sharpVersion }: CacheKeyParts): string {
    return createHash('sha256')
        .update(JSON.stringify([FORMAT_VERSION, sharpVersion, options]))
        .update('\0')
        .update(source)
        .digest('hex');
}

export interface EncodeCacheOptions {
    /** The cache root; entries live under `<dir>/v1/<key[0:2]>/`. */
    dir: string;
    /** The clock in ms, injectable for tests. */
    now?: () => number;
}

/**
 * A disk cache of encoded files shared by processes and checkouts.
 *
 * A file is written to a temporary name and renamed into place, so a reader never sees a partial file. A hit
 * refreshes the file's `mtime`, and `sweep` removes entries unused for 30 days.
 */
export class EncodeCache {
    private readonly root: string;
    private readonly now: () => number;
    private readonly inFlight = new Map<string, Promise<string>>();

    constructor({ dir, now = Date.now }: EncodeCacheOptions) {
        this.root = join(dir, `v${FORMAT_VERSION}`);
        this.now = now;
    }

    /**
     * Returns the path of the cached file, encoding it first when missing. Concurrent calls for the same
     * file in this process encode once.
     *
     * The file is named `<name>.<key prefix>.<extension>`: the key in the name keeps two entries that share a
     * name (an edited source, two `hero.png` in different folders) apart, while the name keeps the files, and the
     * assets built from them, readable.
     *
     * @param key - The `createCacheKey` of the variant; its first two characters pick the shard directory.
     * @param file - The readable part of the entry's file name, and its extension (without the dot).
     * @param encode - Produces the file's bytes.
     * @returns The absolute path of the file.
     */
    getOrCreate(
        key: string,
        file: { name: string; extension: string },
        encode: () => Promise<Uint8Array>,
    ): Promise<string> {
        const path = join(
            this.root,
            key.slice(0, 2),
            `${file.name}.${key.slice(0, FILE_KEY_LENGTH)}.${file.extension}`,
        );
        let pending = this.inFlight.get(path);
        if (!pending) {
            pending = this.load(path, encode).finally(() => this.inFlight.delete(path));
            this.inFlight.set(path, pending);
        }
        return pending;
    }

    /**
     * Deletes entries unused for 30 days, at most once per 24 hours (tracked by the `.swept` marker's `mtime`).
     *
     * @param now - The current time in ms.
     */
    async sweep(now: number = this.now()): Promise<void> {
        const marker = join(this.root, SWEPT_MARKER);
        const swept = await statOrNull(marker);
        if (swept && now - swept.mtimeMs < SWEEP_INTERVAL_MS) {
            return;
        }

        for (const shard of await readDirOrEmpty(this.root)) {
            if (shard === SWEPT_MARKER) {
                continue;
            }
            const shardDir = join(this.root, shard);
            for (const file of await readDirOrEmpty(shardDir)) {
                const path = join(shardDir, file);
                const info = await statOrNull(path);
                if (info && now - info.mtimeMs > MAX_UNUSED_MS) {
                    await unlinkIfExists(path);
                }
            }
            await removeIfEmpty(shardDir);
        }

        await mkdir(this.root, { recursive: true });
        await writeFile(marker, '');
        await utimes(marker, now / 1000, now / 1000);
    }

    private async load(path: string, encode: () => Promise<Uint8Array>): Promise<string> {
        if (await this.touch(path)) {
            return path;
        }

        const bytes = await encode();
        const dir = join(path, '..');
        await mkdir(dir, { recursive: true });
        const temporary = join(dir, `.${randomUUID()}.tmp`);
        try {
            await writeFile(temporary, bytes);
            await rename(temporary, path);
        } catch (error) {
            await unlinkIfExists(temporary);
            throw error;
        }
        return path;
    }

    /** Marks the file as used now; false when it does not exist. */
    private async touch(path: string): Promise<boolean> {
        const seconds = this.now() / 1000;
        try {
            await utimes(path, seconds, seconds);
            return true;
        } catch (error) {
            if (isErrorCode(error, 'ENOENT')) {
                return false;
            }
            throw error;
        }
    }
}

async function statOrNull(path: string): Promise<{ mtimeMs: number } | null> {
    try {
        return await stat(path);
    } catch (error) {
        if (isErrorCode(error, 'ENOENT')) {
            return null;
        }
        throw error;
    }
}

async function readDirOrEmpty(path: string): Promise<string[]> {
    try {
        return await readdir(path);
    } catch (error) {
        if (isErrorCode(error, 'ENOENT') || isErrorCode(error, 'ENOTDIR')) {
            return [];
        }
        throw error;
    }
}

async function unlinkIfExists(path: string): Promise<void> {
    try {
        await unlink(path);
    } catch (error) {
        if (!isErrorCode(error, 'ENOENT')) {
            throw error;
        }
    }
}

/** Removes a directory unless something was written into it meanwhile. */
async function removeIfEmpty(path: string): Promise<void> {
    try {
        await rmdir(path);
    } catch (error) {
        if (!isErrorCode(error, 'ENOTEMPTY') && !isErrorCode(error, 'ENOENT')) {
            throw error;
        }
    }
}
