import { expect, test } from 'bun:test';

import type { LinearGraphqlResponse } from '@nzyme/linear/utils/requestLinearGraphql.js';

import { createGraphqlBackend } from './createGraphqlBackend.js';
import { LinearRateLimitError } from './errors.js';

const RATE_LIMITED: LinearGraphqlResponse = {
    status: 400,
    ok: false,
    isJson: true,
    data: undefined,
    errors: ['Rate limit exceeded'],
};
const VIEWER: LinearGraphqlResponse = {
    status: 200,
    ok: true,
    isJson: true,
    data: { viewer: { id: 'u1', name: 'Ana', organization: { id: 'o1' } } },
    errors: [],
};

test('a rate-limited request is retried after doubling waits while the deadline allows', async () => {
    let clock = 0;
    const waits: number[] = [];
    const answers = [RATE_LIMITED, RATE_LIMITED, VIEWER];
    const backend = createGraphqlBackend({
        authorization: () => Promise.resolve('Bearer t'),
        deadline: 40_000,
        now: () => clock,
        wait: ms => {
            waits.push(ms);
            clock += ms;
            return Promise.resolve();
        },
        request: () => Promise.resolve(answers.shift() ?? VIEWER),
    });

    expect(await backend.viewer()).toEqual({ id: 'u1', name: 'Ana', organizationId: 'o1' });
    expect(waits).toEqual([1000, 2000]);
});

test('a request still rate-limited when the next wait would pass the deadline gives up, so the hook keeps its budget', async () => {
    let clock = 0;
    const backend = createGraphqlBackend({
        authorization: () => Promise.resolve('Bearer t'),
        deadline: 5_000,
        now: () => clock,
        wait: ms => {
            clock += ms;
            return Promise.resolve();
        },
        request: () => Promise.resolve(RATE_LIMITED),
    });

    await expect(backend.viewer()).rejects.toBeInstanceOf(LinearRateLimitError);
    expect(clock).toBe(3000);
});
