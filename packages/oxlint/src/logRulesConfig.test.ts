import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';

import type { OxlintJsonDiagnostic } from './oxlintTestHarness.js';
import { useOxlintHarness } from './oxlintTestHarness.js';

/**
 * Where `nzyme/log-payload` and `nzyme/static-log-message` are on, through the real configs: off in
 * the shared preset a consumer extends, on in nzyme's own root config except in tests and CLI
 * tooling. Override globs resolve against the linted root, so fixtures laid out like this repo hit
 * the same overrides the repo does.
 */
const PRESET_PATH = join(import.meta.dir, '..', '..', 'eslint', 'oxlintrc.json');
const NZYME_CONFIG_PATH = join(import.meta.dir, '..', '..', '..', '.oxlintrc.json');

const RULE_CODES = ['nzyme(log-payload)', 'nzyme(static-log-message)'];

const SOURCE = `declare const logger: any;
declare const order: object;
declare const orderId: string;
logger.info(\`Order \${orderId} shipped\`, order);
new ApplicationError(\`Order \${orderId} failed\`, order);
`;

describe('the shared preset', () => {
    const { lint } = useOxlintHarness({ config: { extends: [PRESET_PATH] }, ruleCode: RULE_CODES });

    it('leaves both rules off, for each consumer to turn on', async () => {
        expect(findingsOf(await lint({ 'packages/utils/src/case.ts': SOURCE }))).toEqual([]);
    });
});

describe("nzyme's own config", () => {
    const { lint } = useOxlintHarness({ config: { extends: [NZYME_CONFIG_PATH] }, ruleCode: RULE_CODES });

    it('reports both rules in a runtime package', async () => {
        expect(findingsOf(await lint({ 'packages/utils/src/case.ts': SOURCE }))).toEqual([
            'nzyme(log-payload) packages/utils/src/case.ts',
            'nzyme(log-payload) packages/utils/src/case.ts',
            'nzyme(static-log-message) packages/utils/src/case.ts',
            'nzyme(static-log-message) packages/utils/src/case.ts',
        ]);
    });

    it('never reports in tests, fixtures, scripts or CLI packages', async () => {
        const diagnostics = await lint({
            'packages/utils/src/case.ts': SOURCE,
            'packages/utils/src/case.test.ts': SOURCE,
            'packages/utils/src/case.spec.ts': SOURCE,
            'packages/utils/src/fixtures/case.ts': SOURCE,
            'packages/utils/scripts/case.ts': SOURCE,
            'scripts/case.ts': SOURCE,
            'packages/cli/src/case.ts': SOURCE,
            'packages/slack-cli/src/case.ts': SOURCE,
            'packages/pulumi/src/cli/case.ts': SOURCE,
        });

        // Only the runtime file, which proves the run linted the fixtures at all.
        expect(new Set(diagnostics.map(fixturePath))).toEqual(new Set(['packages/utils/src/case.ts']));
    });

    it('does not hold a plain `Error` to a static message', async () => {
        const source = 'declare const orderId: string;\nthrow new Error(`Order ${orderId} failed`);\n';

        expect(findingsOf(await lint({ 'packages/utils/src/case.ts': source }))).toEqual([]);
    });
});

/** `code path` of each finding, sorted, so the assertion does not depend on report order. */
function findingsOf(diagnostics: OxlintJsonDiagnostic[]): string[] {
    return diagnostics.map(diagnostic => `${diagnostic.code} ${fixturePath(diagnostic)}`).toSorted();
}

/** The fixture's path below the per-test directory, which oxlint reports as absolute. */
function fixturePath(diagnostic: OxlintJsonDiagnostic): string {
    return diagnostic.filename.replace(/^.*\/nzyme-oxlint-[^/]+\//u, '');
}
