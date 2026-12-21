import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import type { TraceMap } from '@jridgewell/trace-mapping';

import { createBuildInfoReader } from '@nzyme/affected/build/createBuildInfoReader.js';

import { toSourcePath } from './toSourcePath.js';

/** Parameters of {@link BuildChecker.check}. */
export interface CheckBuildParams {
    /** Absolute path of the built JavaScript file. */
    builtFile: string;
    /** Its source map, when it has one. */
    map: TraceMap | undefined;
    /** Absolute path of an input it was built from. */
    input: string;
}

/**
 * Whether a built file reflects an input as it is on disk now:
 * - `current` — it was built from that content;
 * - `stale` — it was built from other content;
 * - `unverifiable` — nothing records what it was built from, so it may be either.
 */
export type BuildStatus = 'current' | 'stale' | 'unverifiable';

/** Tells whether built files reflect their inputs as they are on disk now. */
export interface BuildChecker {
    /**
     * Compares `input` with the content the source map of `builtFile` embeds (`sourcesContent`, as
     * Vite and rollup write it), or else with the XXH3-128 of the file's text the TypeScript build
     * info covering `input` records (what `tsgo` stores as a file's version). With neither, the build
     * is `unverifiable`. An input that
     * is not code (an image, an SVG) and does not match embedded content is current while it is not
     * newer than `builtFile`. A missing `input` is current: a virtual module, or a deleted file the
     * variant check reports by itself.
     */
    check: (params: CheckBuildParams) => BuildStatus;
}

/** An input whose build output embeds its text, or that a TypeScript build info covers. */
const CODE_SOURCE = /\.(?:[cm]?[jt]sx?|vue)$/;

/**
 * Creates a checker of build freshness by content, not modification time — a checkout or a build
 * cache restore changes times without changing what was built — except for assets (see `check`). Files and build infos are read once
 * per checker, so create one per process.
 */
export async function createBuildChecker(root: string): Promise<BuildChecker> {
    const buildInfos = await createBuildInfoReader();
    const texts = new Map<string, string | null>();
    const textHashes = new Map<string, string>();
    const results = new Map<string, BuildStatus>();

    return { check };

    function check(params: CheckBuildParams): BuildStatus {
        const key = `${params.builtFile}\0${params.input}`;
        let status = results.get(key);
        if (status === undefined) {
            status = compare(params);
            results.set(key, status);
        }
        return status;
    }

    function compare({ builtFile, map, input }: CheckBuildParams): BuildStatus {
        const text = readText(input);
        if (text === null) {
            return 'current';
        }

        let embedded = false;
        for (const [index, source] of map?.resolvedSources.entries() ?? []) {
            const content = map?.sourcesContent?.[index];
            if (content == null || toSourcePath(source) !== input) {
                continue;
            }
            if (content === text) {
                return 'current';
            }
            embedded = true;
        }
        if (!CODE_SOURCE.test(input)) {
            // A bundler embeds what it generated from an asset (`export default "data:…"`, a
            // component built from an SVG), never the asset itself, and no build info covers one:
            // only its modification time is left to compare.
            const modifiedAt = statSync(input, { throwIfNoEntry: false })?.mtimeMs ?? Infinity;
            return modifiedAt <= statSync(builtFile).mtimeMs ? 'current' : 'stale';
        }
        if (embedded) {
            return 'stale';
        }

        const versions = findBuildInfoVersions(path.dirname(builtFile), input);
        if (versions.length === 0) {
            return 'unverifiable';
        }
        return versions.includes(hashText(input, text)) ? 'current' : 'stale';
    }

    function readText(file: string): string | null {
        let text = texts.get(file);
        if (text === undefined) {
            try {
                text = readFileSync(file, 'utf8');
            } catch {
                text = null;
            }
            texts.set(file, text);
        }
        return text;
    }

    function hashText(file: string, text: string): string {
        let hash = textHashes.get(file);
        if (hash === undefined) {
            hash = buildInfos.hashText(text);
            textHashes.set(file, hash);
        }
        return hash;
    }

    /** The versions the build infos of the nearest directory at or above `dir` (up to the root) listing `input` record for it. */
    function findBuildInfoVersions(dir: string, input: string): string[] {
        for (let current = dir; ; current = path.dirname(current)) {
            const versions = buildInfos.readVersions(current, input);
            if (versions.length > 0) {
                return versions;
            }
            if (current === root || path.dirname(current) === current || !current.startsWith(root)) {
                return [];
            }
        }
    }
}
