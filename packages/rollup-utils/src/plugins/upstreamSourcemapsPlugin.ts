import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Plugin } from 'rollup';

import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

/**
 * A source map as read from a `sourceMappingURL`. Unlike Rollup's `ExistingRawSourceMap`, a
 * `sourcesContent` entry may be `null`, as the source map spec allows for a source that cannot be read.
 */
interface UpstreamSourceMap {
    version: number;
    file?: string;
    mappings: string;
    names: string[];
    sourceRoot?: string;
    sources: string[];
    sourcesContent?: (string | null)[];
}

/**
 * Rollup plugin that chains the source maps of pre-compiled JavaScript modules into the bundle's map.
 *
 * Packages are bundled from their compiled `dist/*.js`, and Rollup does not read `sourceMappingURL`
 * comments itself: without this plugin the bundle's map stops at the `.js` file instead of the original
 * `.ts`. The plugin loads such a module together with the map its comment points at (a file next to it
 * or an inline `data:` URI) and fills in missing `sourcesContent` from disk, since tsgo never emits it.
 *
 * A module without a `sourceMappingURL` is left to Rollup and the other plugins. A broken or missing
 * map does not fail the build: it is reported as a warning and the module is loaded without it.
 */
export function upstreamSourcemapsPlugin(): Plugin {
    return {
        name: 'upstream-sourcemaps',
        async load(id) {
            if (id.startsWith('\0') || id.includes('?') || !/\.[cm]?js$/.test(id)) {
                return null;
            }

            let code: string;
            try {
                code = await fs.readFile(id, 'utf8');
            } catch {
                // Not a file on disk — Rollup or another plugin will load it.
                return null;
            }

            const url = findSourceMappingUrl(code);
            if (url == null) {
                return null;
            }

            let map: UpstreamSourceMap;
            try {
                map = await readUpstreamMap(id, url);
            } catch (error) {
                this.warn(`Cannot read the source map of ${id}: ${String(error)}`);
                return null;
            }

            // Rollup types `sourcesContent` as `string[]`, yet handles the `null` entries the spec allows;
            // handing the map over as JSON keeps them without a cast.
            return { code, map: JSON.stringify(map) };
        },
    };
}

function findSourceMappingUrl(code: string) {
    let url: string | undefined;
    for (const match of code.matchAll(/^[ \t]*\/\/[#@][ \t]*sourceMappingURL=([^\s'"]+)[ \t]*$/gm)) {
        url = match[1];
    }

    return url;
}

async function readUpstreamMap(id: string, url: string): Promise<UpstreamSourceMap> {
    let json: string;
    let mapDir: string;

    if (url.startsWith('data:')) {
        const comma = url.indexOf(',');
        if (comma < 0) {
            throw new Error('Malformed data URI');
        }

        const meta = url.slice('data:'.length, comma);
        const data = url.slice(comma + 1);
        json = meta.endsWith(';base64') ? Buffer.from(data, 'base64').toString('utf8') : decodeURIComponent(data);
        mapDir = path.dirname(id);
    } else {
        const mapFile = url.startsWith('file:') ? fileURLToPath(url) : path.resolve(path.dirname(id), decodeURI(url));
        json = await fs.readFile(mapFile, 'utf8');
        mapDir = path.dirname(mapFile);
    }

    const map = parseSourceMap(json);
    const sourceDir = path.resolve(mapDir, map.sourceRoot ?? '');
    const sourcesContent = await Promise.all(
        map.sources.map(async (source, index) => {
            const content = map.sourcesContent?.[index];
            if (content != null) {
                return content;
            }

            try {
                return await fs.readFile(path.resolve(sourceDir, source), 'utf8');
            } catch {
                return null;
            }
        }),
    );

    return { ...map, sourcesContent };
}

function parseSourceMap(json: string): UpstreamSourceMap {
    const value: unknown = JSON.parse(json);
    if (
        !isPlainObject(value) ||
        typeof value.version !== 'number' ||
        typeof value.mappings !== 'string' ||
        !isStringArray(value.sources)
    ) {
        throw new Error('Not a source map');
    }

    const names = value.names ?? [];
    if (!isStringArray(names)) {
        throw new Error('Source map `names` is not an array of strings');
    }

    const sourceRoot = value.sourceRoot ?? undefined;
    if (sourceRoot !== undefined && typeof sourceRoot !== 'string') {
        throw new Error('Source map `sourceRoot` is not a string');
    }

    const sourcesContent = value.sourcesContent ?? undefined;
    if (
        sourcesContent !== undefined &&
        !(Array.isArray(sourcesContent) && sourcesContent.every(item => item == null || typeof item === 'string'))
    ) {
        throw new Error('Source map `sourcesContent` is not an array of strings');
    }

    return {
        version: value.version,
        mappings: value.mappings,
        names,
        sourceRoot,
        sources: value.sources,
        sourcesContent,
    };
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string');
}
