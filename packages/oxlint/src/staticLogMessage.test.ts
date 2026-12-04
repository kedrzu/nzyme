import { describe, expect, it } from 'bun:test';

import { PLUGIN_PATH, lineOf, linesOf, useOxlintHarness } from './oxlintTestHarness.js';

/**
 * End-to-end over the real `oxlint` binary and the built plugin (see `oxlintTestHarness.ts`). Each
 * case asserts the exact lines reported, so an allowed line wrongly reported fails as loudly as a
 * rejected one let through.
 */
const RULE_CODE = 'nzyme(static-log-message)';

describe('nzyme/static-log-message with default options', () => {
    const { lint } = useOxlintHarness({
        config: { jsPlugins: [PLUGIN_PATH], rules: { 'nzyme/static-log-message': 'error' } },
        ruleCode: RULE_CODE,
    });

    it('allows string literals, templates without substitutions and calls without arguments', async () => {
        const source = `declare const logger: any;
declare const log: any;
declare const orderId: bigint;
logger.info('Order shipped', { orderId });
log.warn("Retrying");
logger.error(\`Failed\`);
new Error('Failed');
new Error(\`Failed\`, { cause: orderId });
new ApplicationError('Failed', { orderId });
new Error();
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([]);
    });

    it('reports templates with substitutions, concatenations, identifiers and calls', async () => {
        const source = `declare const logger: any;
declare const log: any;
declare const orderId: bigint;
declare const message: string;
declare function describe(): string;
logger.info(\`Order \${orderId} shipped\`);
log.debug('Order ' + orderId);
logger.warn(message);
logger?.warn(message);
logger.trace(describe());
new Error(\`Unknown order \${orderId}\`);
new ApplicationError(message, { orderId });
`;

        const diagnostics = await lint({ 'case.ts': source });

        expect(linesOf(diagnostics)).toEqual([
            lineOf(source, 'logger.info('),
            lineOf(source, 'log.debug('),
            lineOf(source, 'logger.warn('),
            lineOf(source, 'logger?.warn('),
            lineOf(source, 'logger.trace('),
            lineOf(source, 'new Error('),
            lineOf(source, 'new ApplicationError('),
        ]);
        expect(diagnostics[0]?.message).toContain('move the variable parts into the payload');
    });

    it('ignores other receivers, `this.logger` and classes that are not listed', async () => {
        const source = `declare const console: any;
declare const self: any;
declare const message: string;
console.error(message);
self.logger.info(message);
new TypeError(message);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([]);
    });
});

describe('nzyme/static-log-message with options', () => {
    const { lint } = useOxlintHarness({
        config: {
            jsPlugins: [PLUGIN_PATH],
            rules: { 'nzyme/static-log-message': ['error', { loggers: ['audit'], errorClasses: ['DomainError'] }] },
        },
        ruleCode: RULE_CODE,
    });

    it('checks only the listed loggers and error classes', async () => {
        const source = `declare const message: string;
audit.info(message);
logger.info(message);
new DomainError(message);
new Error(message);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([
            lineOf(source, 'audit.info'),
            lineOf(source, 'new DomainError'),
        ]);
    });
});
