import { readFileSync } from 'node:fs';

import type { BuildChecker } from '../probe/createBuildChecker.js';
import { createSourceLocator } from '../probe/createSourceLocator.js';
import { resolveAppFile } from './resolveAppFile.js';
import type { TracedApp } from './TracedApp.js';

/** One script's JavaScript coverage, as Chromium's `page.coverage.stopJSCoverage()` returns it. */
export interface BrowserScriptCoverage {
    url: string;
    source?: string;
    functions: BrowserFunctionCoverage[];
}

/** One function of {@link BrowserScriptCoverage}: its first range spans the whole function. */
export interface BrowserFunctionCoverage {
    functionName: string;
    ranges: { startOffset: number; endOffset: number; count: number }[];
}

/** Parameters of {@link mapBrowserCoverage}. */
export interface MapBrowserCoverageParams {
    coverage: readonly BrowserScriptCoverage[];
    apps: readonly TracedApp[];
    /** Absolute project root. */
    root: string;
    buildChecker: BuildChecker;
}

/** The source files a browser ran, as root-relative paths. */
export interface BrowserExecution {
    /** Sources with at least one function that ran. */
    executed: string[];
    /**
     * Sources of every loaded script, executed or not, that the script was not built from as they are
     * now: code that ran only at a module's top level is in no `executed`, yet its file is hashed.
     */
    stale: string[];
    /** Sources of every loaded script whose content the script's source map does not record. */
    unverifiable: string[];
}

/**
 * Maps Chromium JavaScript coverage to the source files whose functions ran, through the source maps
 * of the apps' built scripts. Only scripts served from an app's origin and found in its
 * `outputDir` are mapped; the top level of a script is not a function run (what it defines is
 * reached through imports).
 */
export function mapBrowserCoverage(params: MapBrowserCoverageParams): BrowserExecution {
    const { coverage, apps, root, buildChecker } = params;
    const executed = new Set<string>();
    const stale = new Set<string>();
    const unverifiable = new Set<string>();

    for (const script of coverage) {
        const file = resolveAppFile({ url: script.url, apps, root, dir: 'outputDir' });
        if (file === undefined || !/\.[cm]?js$/.test(file)) {
            continue;
        }

        const code = script.source ?? readFileSync(file, 'utf8');
        const locator = createSourceLocator({ file, code, root, buildChecker });
        for (const fn of script.functions) {
            const range = fn.ranges[0];
            if (
                range === undefined ||
                range.count === 0 ||
                (range.startOffset === 0 && range.endOffset >= code.length)
            ) {
                continue;
            }
            const source = locator.sourceAt(range.startOffset);
            if (source !== undefined) {
                executed.add(source);
            }
        }

        const build = locator.checkBuild(locator.sources);
        for (const source of build.stale) {
            stale.add(source);
        }
        for (const source of build.unverifiable) {
            unverifiable.add(source);
        }
    }

    return { executed: [...executed], stale: [...stale], unverifiable: [...unverifiable] };
}
