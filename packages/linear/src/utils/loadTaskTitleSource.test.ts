import type { LinearClient } from '@linear/sdk';
import { AuthenticationLinearError, InvalidInputLinearError } from '@linear/sdk';
import { expect, test } from 'bun:test';

import { loadTaskTitleSource } from './loadTaskTitleSource.js';

test('a known task loads its ID, title and project', async () => {
    const client = createClient(() =>
        Promise.resolve({
            identifier: 'ABC-1',
            title: 'Patient list',
            project: Promise.resolve({ name: 'Doctor app' }),
        }),
    );

    expect(await loadTaskTitleSource(client, 'ABC-1')).toEqual({
        identifier: 'ABC-1',
        title: 'Patient list',
        projectName: 'Doctor app',
    });
});

test('a task without a project loads without one', async () => {
    const client = createClient(() =>
        Promise.resolve({ identifier: 'ABC-1', title: 'Patient list', project: Promise.resolve(undefined) }),
    );

    expect(await loadTaskTitleSource(client, 'ABC-1')).toEqual({
        identifier: 'ABC-1',
        title: 'Patient list',
        projectName: undefined,
    });
});

test('a task looked up by an old ID loads the ID Linear has for it now', async () => {
    const client = createClient(() =>
        Promise.resolve({ identifier: 'XYZ-7', title: 'Patient list', project: Promise.resolve(undefined) }),
    );

    expect(await loadTaskTitleSource(client, 'ABC-1')).toMatchObject({ identifier: 'XYZ-7' });
});

test('an ID Linear does not know loads as undefined', async () => {
    const client = createClient(() => Promise.reject(new InvalidInputLinearError()));

    expect(await loadTaskTitleSource(client, 'SENTRY-1A2')).toBeUndefined();
});

test('any other failure is rethrown, never taken for an unknown task', async () => {
    const client = createClient(() => Promise.reject(new AuthenticationLinearError()));

    await expect(loadTaskTitleSource(client, 'ABC-1')).rejects.toThrow(AuthenticationLinearError);
});

/**
 * A `LinearClient` stub whose `issue()` answers with `issue`.
 */
function createClient(issue: () => Promise<unknown>): LinearClient {
    return { issue } as unknown as LinearClient;
}
