import { expect, test } from 'bun:test';

import type { ApplicationErrorPayload } from './ApplicationError.js';
import { ApplicationError } from './ApplicationError.js';
import { createTestLogger } from './createTestLogger.js';
import type { LoggerPayload } from './Logger.js';

/**
 * The payload contract, checked by `tsgo --build` through the `@ts-expect-error` lines and at runtime
 * through the captured entries: `error` and `cause` take any thrown value unmodified — what a
 * transport hands to error tracking — while every other field is a `LogValue`.
 */
const thrown: unknown = 'a thrown string';
const order = { id: 1n };

/** `any`, reached through a library type rather than spelled out. */
type JsonParsed = ReturnType<typeof JSON.parse>;

test('`error` carries any thrown value, unmodified, next to scalar fields', () => {
    const { logger, logs } = createTestLogger('test');
    const error = new Error('boom');

    logger.error('Failed', { error, orderId: 1n, status: 'failed', retries: 2, final: true, tags: ['a', 'b'] });
    logger.error('Failed', { error: thrown, note: null, missing: undefined });

    expect(logs[0]?.data?.error).toBe(error);
    expect(logs[0]?.data?.orderId).toBe(1n);
    expect(logs).toHaveLength(2);
});

test('a payload field that is not a log value does not compile', () => {
    const { logger } = createTestLogger('test');

    // @ts-expect-error an object
    logger.info('Order', { order });
    // @ts-expect-error `unknown`
    logger.info('Order', { thrown });
    // @ts-expect-error a list of objects
    logger.info('Order', { orders: [order] });

    expect(logger.name).toBe('test');
});

test('a field typed `any` is rejected, though `any` is assignable to every other type', () => {
    // A value typed `any` cannot be built here without tripping `no-unsafe-assignment`, so the
    // payload types are asked directly: the field must resolve to `never`.
    const loggerRejectsAny: [LoggerPayload<{ anything: JsonParsed }>['anything']] extends [never] ? true : false = true;
    const errorRejectsAny: [ApplicationErrorPayload<{ anything: JsonParsed }>['anything']] extends [never]
        ? true
        : false = true;

    expect([loggerRejectsAny, errorRejectsAny]).toEqual([true, true]);
});

test('ApplicationError data takes any `cause` and a `logger`, and log values otherwise', () => {
    const { logger } = createTestLogger('test');
    const error = new ApplicationError('Failed', { cause: thrown, logger, orderId: 1n });

    // @ts-expect-error an object
    void new ApplicationError('Failed', { order });
    // @ts-expect-error `unknown` outside `cause`
    void new ApplicationError('Failed', { thrown });

    expect(error.data.orderId).toBe(1n);
    expect(error.data.cause).toBe(thrown);
    expect(error.data.logger).toBe(logger);
});
