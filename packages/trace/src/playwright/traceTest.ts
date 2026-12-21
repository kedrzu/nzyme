import { test } from '@playwright/test';
import type { Browser, BrowserContext, LaunchOptions, Page, Response } from '@playwright/test';

import { getProjectRoot } from '@nzyme/project-utils/getProjectRoot.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { createBuildChecker } from '../probe/createBuildChecker.js';
import type { BuildChecker } from '../probe/createBuildChecker.js';

import { TRACE_LABEL_COOKIE, TRACE_LABEL_HEADER } from '../runtime/readTraceLabel.js';
import { mapBrowserAssets } from './browserAssets.js';
import { mapBrowserCoverage } from './browserCoverage.js';
import type { BrowserFunctionCoverage } from './browserCoverage.js';
import { BROWSER_TRACE_ATTACHMENT } from './BrowserTrace.js';
import type { BrowserTrace } from './BrowserTrace.js';
import { getTestTraceLabel } from './getTestTraceLabel.js';
import { resolveAppFile } from './resolveAppFile.js';
import type { TracedApp } from './TracedApp.js';

/** Options of {@link traceTest}, set in the Playwright config's `use`. */
export interface TraceTestOptions {
    /**
     * Turns tracing on. An object rather than the array of apps: Playwright would read an array
     * option value as a `[value, fixtureOptions]` tuple.
     */
    nzymeTrace: TraceTestConfig | undefined;
}

/** The value of the `nzymeTrace` option of {@link traceTest}. */
export interface TraceTestConfig {
    /** The apps the tests' browsers load. */
    apps: TracedApp[];
}

/** The per-test fixture of {@link traceTest}; `undefined` with tracing off. */
interface TraceTestFixtures {
    _nzymeBrowserTracer: BrowserTracer | undefined;
}

/** The worker fixtures of {@link traceTest}: its option, and caches shared by the worker's tests. */
interface TraceWorkerFixtures extends TraceTestOptions {
    /** `undefined` with tracing off. */
    _nzymeBuildChecker: BuildChecker | undefined;
}

/** Collects what the browsers of one test attempt run and fetch. */
interface BrowserTracer {
    label: string;
    /**
     * Labels a context with the test's cookie and traces its pages; idempotent. `javaScriptEnabled` is
     * the context's own option, by default what the test's `use` says.
     */
    adopt(context: BrowserContext, javaScriptEnabled?: boolean): Promise<void>;
    /** Collects the coverage of the pages still open. */
    finish(): Promise<BrowserTrace>;
}

/** The URL the script of {@link getDocumentMark} has in the coverage. */
const DOCUMENT_MARK_URL = 'nzyme-trace://document';

/** The function that script calls in an app's document. */
const DOCUMENT_MARK_FUNCTION = 'nzymeTraceDocument';

/**
 * Chromium features that swap the renderer process on a navigation (`page.goto`) and so drop the
 * coverage of the page before it: with them, a test navigating twice loses its first page's code.
 */
const PROCESS_SWAP_FEATURES = immutable(['BackForwardCache', 'ProactivelySwapBrowsingInstance', 'RenderDocument']);

/**
 * A Playwright `test` that traces each test for test selection: every browser context of the test —
 * the `context` fixture and any it creates with `browser.newContext()` — sends the test's trace
 * label (`getTestTraceLabel`) in the `x-nzyme-trace` header and the `nzyme-trace` cookie for
 * `localhost`, and the Chromium JavaScript coverage of its pages and the app assets they fetch are
 * attached to the test result for `TraceReporter`. Re-export it as the suite's `test`, and set
 * `nzymeTrace` in `use`; without it nothing changes.
 */
export const traceTest = test.extend<TraceTestFixtures, TraceWorkerFixtures>({
    nzymeTrace: [undefined, { scope: 'worker', option: true }],

    _nzymeBuildChecker: [
        async ({ nzymeTrace }, use, workerInfo) => {
            await use(nzymeTrace ? await createBuildChecker(getProjectRoot(workerInfo.config.rootDir)) : undefined);
        },
        { scope: 'worker' },
    ],

    launchOptions: [
        async ({ launchOptions, nzymeTrace }, use) => {
            await use(nzymeTrace ? withoutProcessSwaps(launchOptions) : launchOptions);
        },
        { scope: 'worker' },
    ],

    extraHTTPHeaders: async ({ extraHTTPHeaders, nzymeTrace }, use, testInfo) => {
        await use(
            nzymeTrace ? { ...extraHTTPHeaders, [TRACE_LABEL_HEADER]: getTestTraceLabel(testInfo) } : extraHTTPHeaders,
        );
    },

    _nzymeBrowserTracer: [
        async ({ browser, javaScriptEnabled, nzymeTrace, _nzymeBuildChecker }, use, testInfo) => {
            if (!nzymeTrace || !_nzymeBuildChecker) {
                await use(undefined);
                return;
            }

            const tracer = createBrowserTracer({
                label: getTestTraceLabel(testInfo),
                apps: nzymeTrace.apps,
                root: getProjectRoot(testInfo.config.rootDir),
                buildChecker: _nzymeBuildChecker,
                javaScriptEnabled: javaScriptEnabled ?? true,
            });
            const restore = labelNewContexts(browser, tracer);
            let trace: BrowserTrace;
            try {
                await use(tracer);
            } finally {
                restore();
                trace = await tracer.finish();
            }
            await testInfo.attach(BROWSER_TRACE_ATTACHMENT, {
                body: JSON.stringify(trace),
                contentType: 'application/json',
            });
        },
        { auto: true },
    ],

    context: async ({ context, _nzymeBrowserTracer }, use) => {
        await _nzymeBrowserTracer?.adopt(context);
        await use(context);
    },
});

/** Parameters of {@link createBrowserTracer}. */
interface CreateBrowserTracerParams {
    label: string;
    apps: TracedApp[];
    root: string;
    buildChecker: BuildChecker;
    /** The test's `javaScriptEnabled` option, which every context it creates inherits. */
    javaScriptEnabled: boolean;
}

function createBrowserTracer(params: CreateBrowserTracerParams): BrowserTracer {
    const { label, apps, root, buildChecker } = params;
    const origins = new Set(apps.map(app => new URL(app.origin).origin));
    const contexts = new Set<BrowserContext>();
    const coverageStarts = new Map<Page, Promise<void>>();
    const collected = new Set<Page>();
    const fetched = new Set<string>();
    /** How many times each script was fetched, and how many coverage entries it has: one per document. */
    const fetchedScripts = new Map<string, number>();
    const coveredScripts = new Map<string, number>();
    /** How many documents of the apps were loaded, and how many the coverage still holds the mark of. */
    let loadedDocuments = 0;
    let coveredDocuments = 0;
    /** Service and web worker scripts: page coverage never covers them, and their code is not traced. */
    const workerScripts = new Set<string>();
    const executed = new Set<string>();
    const stale = new Set<string>();
    const unverifiable = new Set<string>();
    let incomplete: string | undefined;

    return { adopt, finish, label };

    async function adopt(context: BrowserContext, javaScriptEnabled = params.javaScriptEnabled): Promise<void> {
        if (contexts.has(context)) {
            return;
        }
        contexts.add(context);

        await context.addCookies([{ name: TRACE_LABEL_COOKIE, value: label, domain: 'localhost', path: '/' }]);
        context.on('requestfinished', request => fetched.add(request.url()));
        // Its pages run no script, and Chromium refuses to start coverage on them, so only the `public/` files
        // they fetched are recorded. A bundled image a test checks there must be in the suite's `fullRunTriggers`.
        if (!javaScriptEnabled) {
            return;
        }

        await context.addInitScript({ content: getDocumentMark(origins) });
        context.on('response', response => {
            if (isAppDocument(response, origins)) {
                loadedDocuments++;
            }
        });
        context.on('requestfinished', request => {
            const url = request.url();
            // A request a service worker made is not a page's script.
            if (request.resourceType() === 'script' && !request.serviceWorker()) {
                fetchedScripts.set(url, (fetchedScripts.get(url) ?? 0) + 1);
            }
        });
        context.on('page', page => void startCoverage(page));
        context.on('serviceworker', worker => workerScripts.add(worker.url()));

        const newPage = context.newPage.bind(context);
        context.newPage = async () => {
            const page = await newPage();
            await startCoverage(page);
            return page;
        };
        const close = context.close.bind(context);
        context.close = async options => {
            await Promise.all(context.pages().map(collect));
            await close(options);
        };

        await Promise.all(context.pages().map(startCoverage));
    }

    async function finish(): Promise<BrowserTrace> {
        for (const context of contexts) {
            await Promise.all(context.pages().map(collect));
        }

        for (const context of contexts) {
            for (const worker of context.serviceWorkers()) {
                workerScripts.add(worker.url());
            }
        }
        // With every document's mark covered, a script fetched more often than covered is one a page was left
        // before it ran, not a gap.
        // A missing mark alone is no gap either, so the scripts are counted too: a navigation answered with a
        // download or a 204 makes no document, and a popup's mark runs before its coverage starts, while its app
        // code usually runs after. Popup code that ran too early goes unnoticed when its script has an entry.
        if (coveredDocuments < loadedDocuments) {
            for (const [url, fetches] of fetchedScripts) {
                if (workerScripts.has(url)) {
                    continue;
                }
                // A document whose coverage was lost (its renderer was swapped, or it closed on its own)
                // fetched a script of an app: a gap, not "nothing ran".
                const covered = coveredScripts.get(url) ?? 0;
                if (covered < fetches && resolveAppFile({ url, apps, root, dir: 'outputDir' }) !== undefined) {
                    incomplete ??= `the coverage of ${url} was lost`;
                }
            }
        }

        const trace: BrowserTrace = {
            executed: [...executed],
            assets: mapBrowserAssets({ urls: fetched, apps, root }),
            stale: [...stale],
            unverifiable: [...unverifiable],
        };
        if (incomplete !== undefined) {
            trace.incomplete = incomplete;
        }
        return trace;
    }

    function startCoverage(page: Page): Promise<void> {
        let started = coverageStarts.get(page);
        if (!started) {
            started = page.coverage.startJSCoverage({ resetOnNavigation: false }).catch((error: unknown) => {
                incomplete ??= `JavaScript coverage did not start: ${String(error)}`;
            });
            coverageStarts.set(page, started);
            page.on('worker', worker => workerScripts.add(worker.url()));

            const closePage = page.close.bind(page);
            page.close = async options => {
                await collect(page);
                await closePage(options);
            };
            page.on('close', () => {
                if (!collected.has(page)) {
                    incomplete ??= `a page closed before its coverage was collected: ${page.url()}`;
                }
            });
        }
        return started;
    }

    async function collect(page: Page): Promise<void> {
        if (collected.has(page)) {
            return;
        }
        collected.add(page);
        await coverageStarts.get(page);
        try {
            const coverage = await page.coverage.stopJSCoverage();
            for (const script of coverage) {
                if (script.url === DOCUMENT_MARK_URL) {
                    coveredDocuments += script.functions.some(isCalledDocumentMark) ? 1 : 0;
                    continue;
                }
                coveredScripts.set(script.url, (coveredScripts.get(script.url) ?? 0) + 1);
            }
            const execution = mapBrowserCoverage({ coverage, apps, root, buildChecker });
            for (const file of execution.executed) {
                executed.add(file);
            }
            for (const file of execution.stale) {
                stale.add(file);
            }
            for (const file of execution.unverifiable) {
                unverifiable.add(file);
            }
        } catch (error) {
            incomplete ??= `JavaScript coverage could not be collected: ${String(error)}`;
        }
    }
}

/**
 * A script for every new document that calls a named function in those of the apps. It runs before the
 * document's own scripts, so coverage that holds the call holds the document's code. The reverse can fail: a
 * popup's coverage can start after the call and still hold app code.
 */
function getDocumentMark(origins: ReadonlySet<string>): string {
    // `location.protocol`: a `blob:` document has the origin of the page that made it, but was never fetched.
    return `
        if (location.protocol.startsWith('http') && ${JSON.stringify([...origins])}.includes(location.origin)) {
            (function ${DOCUMENT_MARK_FUNCTION}() {})();
        }
        //# sourceURL=${DOCUMENT_MARK_URL}
    `;
}

function isCalledDocumentMark(fn: BrowserFunctionCoverage): boolean {
    return fn.functionName === DOCUMENT_MARK_FUNCTION && (fn.ranges[0]?.count ?? 0) > 0;
}

/** Whether a response is a document of an app; a redirect is none. */
function isAppDocument(response: Response, origins: ReadonlySet<string>): boolean {
    const status = response.status();
    return (
        response.request().isNavigationRequest() &&
        (status < 300 || status >= 400) &&
        origins.has(new URL(response.url()).origin)
    );
}

/**
 * Makes `browser.newContext()` label and trace each context it creates, until the returned restore
 * function is called: the worker's browser outlives the test.
 */
function labelNewContexts(browser: Browser, tracer: BrowserTracer): () => void {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
        const context = await newContext({
            ...options,
            extraHTTPHeaders: { ...options?.extraHTTPHeaders, [TRACE_LABEL_HEADER]: tracer.label },
        });
        await tracer.adopt(context, options?.javaScriptEnabled);
        return context;
    };
    // The prototype's method shows through again.
    return () => Reflect.deleteProperty(browser, 'newContext');
}

function withoutProcessSwaps<TOptions extends Pick<LaunchOptions, 'args'>>(options: TOptions): TOptions {
    const args = [...(options.args ?? [])];
    const index = args.findIndex(arg => arg.startsWith('--disable-features='));
    if (index === -1) {
        args.push(`--disable-features=${PROCESS_SWAP_FEATURES.join(',')}`);
    } else {
        args[index] = [args[index], ...PROCESS_SWAP_FEATURES].join(',');
    }
    return { ...options, args };
}
