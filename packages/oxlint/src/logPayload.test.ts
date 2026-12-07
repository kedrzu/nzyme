import { describe, expect, it } from 'bun:test';

import { PLUGIN_PATH, lineOf, linesOf, useOxlintHarness } from './oxlintTestHarness.js';

/**
 * End-to-end over the real `oxlint` binary and the built plugin (see `oxlintTestHarness.ts`). Each
 * case asserts the exact lines reported, so an allowed line wrongly reported fails as loudly as a
 * rejected one let through.
 */
const RULE_CODE = 'nzyme(log-payload)';

describe('nzyme/log-payload with default options', () => {
    const { lint } = useOxlintHarness({
        config: { jsPlugins: [PLUGIN_PATH], rules: { 'nzyme/log-payload': 'error' } },
        ruleCode: RULE_CODE,
    });

    it('allows object literals of named fields and an absent payload', async () => {
        const source = `declare const logger: any;
declare const log: any;
declare const orderId: bigint;
declare const error: unknown;
logger.info('Order shipped', { orderId, itemCount: 2, 'quoted-key': true });
log.error('Failed', { orderId, error });
logger.debug('No payload');
logger.trace(\`Static\`, {});
new ApplicationError('Failed', { orderId, cause: error });
new ApplicationError('No data');
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([]);
    });

    it('reports a payload that is a variable, a call or any other expression', async () => {
        const source = `declare const logger: any;
declare const log: any;
declare const order: object;
declare function summarize(): object;
logger.info('Order shipped', order);
logger?.debug('Order shipped', order);
log.warn('Order shipped', summarize());
logger.error('Failed', order ?? {});
new ApplicationError('Failed', order);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([
            lineOf(source, "logger.info('Order shipped'"),
            lineOf(source, 'logger?.debug('),
            lineOf(source, 'log.warn('),
            lineOf(source, 'logger.error('),
            lineOf(source, 'new ApplicationError('),
        ]);
    });

    it('reports a spread and a computed key inside the literal', async () => {
        const source = `declare const logger: any;
declare const order: object;
declare const failure: object;
declare const key: string;
logger.info('Order shipped', {
    ...order,
});
logger.info('Order shipped', {
    [key]: 1,
});
new ApplicationError('Failed', {
    ...failure,
});
`;

        const diagnostics = await lint({ 'case.ts': source });

        expect(linesOf(diagnostics)).toEqual([
            lineOf(source, '...order'),
            lineOf(source, '[key]: 1'),
            lineOf(source, '...failure'),
        ]);
        expect(diagnostics[0]?.message).toContain('instead of spreading');
        expect(diagnostics[1]?.message).toContain('not a computed key');
    });

    it('ignores other receivers, other methods, `this.logger` and classes that are not listed', async () => {
        const source = `declare const console: any;
declare const order: object;
declare const self: any;
console.info('x', order);
logger.log('x', order);
self.logger.info('x', order);
new Error('x', order);
new OtherError('x', order);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([]);
    });
});

describe('nzyme/log-payload with options', () => {
    const { lint } = useOxlintHarness({
        config: {
            jsPlugins: [PLUGIN_PATH],
            rules: { 'nzyme/log-payload': ['error', { loggers: ['audit'], errorClasses: ['DomainError'] }] },
        },
        ruleCode: RULE_CODE,
    });

    it('checks only the listed loggers and error classes', async () => {
        const source = `declare const order: object;
audit.info('x', order);
logger.info('x', order);
new DomainError('x', order);
new ApplicationError('x', order);
`;

        expect(linesOf(await lint({ 'case.ts': source }))).toEqual([
            lineOf(source, 'audit.info'),
            lineOf(source, 'new DomainError'),
        ]);
    });
});
