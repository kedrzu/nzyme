import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { resolvePackageJSON } from 'pkg-types';
import type { ModuleInfo } from 'rollup';

import { relativeInsidePosixPath } from '@nzyme/project-utils/relativeInsidePosixPath.js';
import { isStringArray } from '@nzyme/utils/array/isStringArray.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

/**
 * Rollup plugin that chains the source maps of pre-compiled JavaScript modules into the bundle's map.
 *
 * Packages are bundled from their compiled `dist/*.js`, and Rollup does not read `sourceMappingURL`
 * comments itself: without this plugin the bundle's map stops at the `.js` file instead of the original
 * `.ts`. The plugin loads such a module together with the map its comment points at (a file next to it
 * or an inline base64 `data:` URI) and fills in missing `sourcesContent` from disk, since tsgo never
 * emits it — only for sources inside the package that owns the module; any other source is left
 * without content.
 *
 * A module without a `sourceMappingURL` is left to Rollup and the other plugins. A missing map, any other
 * `sourceMappingURL` form, or a map without string `mappings` and `sources` does not fail the build: it
 * is reported as a warning and the module is loaded without a map.
 *
 * In watch mode a map file is watched, and a cached module whose map changed is transformed again: Rollup
 * reuses a cached module whenever its code is unchanged, and a types-only edit changes the map alone.
 */
export function upstreamSourcemapsPlugin(): UpstreamSourcemapsPlugin {
    // The map each module was last loaded with (`null`: none), and the modules whose map changed since.
    const loadedMaps = new Map<string, string | null>();
    const changedMaps = new Set<string>();

    return {
        name: 'upstream-sourcemaps',
        shouldTransformCachedModule({ id }) {
            return changedMaps.has(id);
        },
        async load(this: UpstreamSourcemapsPluginContext, id: string) {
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

            // Rollup types `sourcesContent` as `string[]`, yet handles the `null` entries the spec allows;
            // handing the map over as JSON keeps them without a cast.
            let map: string | null = null;
            try {
                map = JSON.stringify(await readUpstreamMap(id, url, mapFile => this.addWatchFile(mapFile)));
            } catch (error) {
                this.warn(`Cannot read the source map of ${id}: ${String(error)}`);
            }

            if (loadedMaps.get(id) === map) {
                changedMaps.delete(id);
            } else {
                changedMaps.add(id);
            }
            loadedMaps.set(id, map);

            return map == null ? null : { code, map };
        },
    };
}

/**
 * {@link upstreamSourcemapsPlugin} typed by the hooks it has and the context they use rather than by
 * Rollup's `Plugin`, so that both Rollup and Vite, whose plugins Rolldown types, accept it.
 * `shouldTransformCachedModule` is Rollup's alone; Rolldown never calls it.
 */
export interface UpstreamSourcemapsPlugin {
    name: string;
    shouldTransformCachedModule(module: Pick<ModuleInfo, 'id'>): boolean;
    load(this: UpstreamSourcemapsPluginContext, id: string): Promise<UpstreamSourcemapsLoadResult | null>;
}

/** A module loaded by {@link upstreamSourcemapsPlugin}, with its upstream map as JSON. */
interface UpstreamSourcemapsLoadResult {
    code: string;
    map: string;
}

/** The part of the bundler's plugin context {@link upstreamSourcemapsPlugin} uses. */
interface UpstreamSourcemapsPluginContext {
    addWatchFile(id: string): void;
    warn(message: string): void;
}

function findSourceMappingUrl(code: string) {
    let url: string | undefined;
    for (const match of code.matchAll(/^[ \t]*\/\/[#@][ \t]*sourceMappingURL=([^\s'"]+)[ \t]*$/gm)) {
        url = match[1];
    }

    return url;
}

async function readUpstreamMap(id: string, url: string, watchMapFile: (mapFile: string) => void) {
    const moduleDir = path.dirname(id);
    const unsupported = new Error(
        `Unsupported sourceMappingURL ${url}: only a base64 data URI or a file next to the module`,
    );
    let json: string;

    if (url.startsWith('data:')) {
        const base64Prefix = /^data:[^,]*;base64,/.exec(url);
        if (base64Prefix == null) {
            throw unsupported;
        }
        json = Buffer.from(url.slice(base64Prefix[0].length), 'base64').toString('utf8');
    } else {
        // Only a map file next to the module, so the map's sources resolve against the module's directory,
        // as Rollup resolves them.
        const mapFile = path.resolve(moduleDir, decodeURI(url));
        if (path.dirname(mapFile) !== moduleDir) {
            throw unsupported;
        }
        // Watched before reading, so a map that is missing or half-written now still triggers a rebuild.
        watchMapFile(mapFile);
        json = await fs.readFile(mapFile, 'utf8');
    }

    const map: unknown = JSON.parse(json);
    if (!isPlainObject(map) || typeof map.mappings !== 'string' || !isStringArray(map.sources)) {
        throw new Error('Not a source map');
    }

    const sourceDir = path.resolve(moduleDir, typeof map.sourceRoot === 'string' ? map.sourceRoot : '');
    const sources = map.sources.map(source => path.resolve(sourceDir, source));
    const existingContent = Array.isArray(map.sourcesContent) ? map.sourcesContent : [];
    const packageDir = await findPackageDir(id);
    const sourcesContent = await Promise.all(
        sources.map(async (source, index) => {
            const content: unknown = existingContent[index];
            if (typeof content === 'string') {
                return content;
            }

            return packageDir == null ? null : await readFileInside(packageDir, source);
        }),
    );

    // `sources` are absolute now, so `sourceRoot` no longer applies.
    return { ...map, names: map.names ?? [], sourceRoot: undefined, sources, sourcesContent };
}

async function findPackageDir(id: string) {
    try {
        return await fs.realpath(path.dirname(await resolvePackageJSON(id)));
    } catch {
        return null;
    }
}

/**
 * Reads a source file only when it lies inside the package that owns the map: a map from a dependency
 * must not pull an arbitrary file of the build machine into the bundle's map.
 */
async function readFileInside(root: string, file: string) {
    try {
        const realFile = await fs.realpath(file);
        return relativeInsidePosixPath(root, realFile) == null ? null : await fs.readFile(realFile, 'utf8');
    } catch {
        return null;
    }
}
