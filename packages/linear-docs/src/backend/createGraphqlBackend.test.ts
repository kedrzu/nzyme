import { expect, test } from 'bun:test';

import type { LinearGraphqlResponse } from '@nzyme/linear/utils/requestLinearGraphql.js';

import { createGraphqlBackend } from './createGraphqlBackend.js';
import { LinearNetworkError, LinearRateLimitError } from './errors.js';

const RATE_LIMITED: LinearGraphqlResponse = {
    status: 400,
    ok: false,
    isJson: true,
    data: undefined,
    errors: ['Rate limit exceeded'],
};

test('a rate-limited request throws at once, never retried, so the hook ends and the next run tries again', async () => {
    let requests = 0;
    const backend = createGraphqlBackend({
        authorization: () => Promise.resolve('Bearer t'),
        request: () => {
            requests += 1;
            return Promise.resolve(RATE_LIMITED);
        },
    });

    await expect(backend.viewer()).rejects.toBeInstanceOf(LinearRateLimitError);
    expect(requests).toBe(1);
});

test('a request is not sent once the run is out of time', async () => {
    let requests = 0;
    const backend = createGraphqlBackend({
        authorization: () => Promise.resolve('Bearer t'),
        deadline: 1_000,
        now: () => 1_000,
        request: () => {
            requests += 1;
            return Promise.resolve(RATE_LIMITED);
        },
    });

    await expect(backend.viewer()).rejects.toBeInstanceOf(LinearNetworkError);
    expect(requests).toBe(0);
});
