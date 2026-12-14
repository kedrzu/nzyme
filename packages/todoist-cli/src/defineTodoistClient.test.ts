import { afterEach, expect, test } from 'bun:test';

import { createContainer } from '@nzyme/ioc/Container.js';
import { defineInjectable } from '@nzyme/ioc/Injectable.js';

import type { FakeTodoist } from './__fixtures__/fakeTodoist.js';
import { fakeTodoistTask, getClosedTodoistUrl, startFakeTodoist } from './__fixtures__/fakeTodoist.js';
import { defineTodoistClient } from './defineTodoistClient.js';
import { TodoistError } from './TodoistError.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { TodoistTaskList } from './TodoistTaskList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';

const TOKEN = 'todoist/token-sentinel-9c1e';
const API_TOKEN = defineInjectable(() => TOKEN);

const fakes: FakeTodoist[] = [];

afterEach(async () => {
    await Promise.all(fakes.splice(0).map(fake => fake.stop()));
});

test('sends the bearer token and the user agent, and scrubs the token from a body echoing it', async () => {
    const fake = startFake({
        'GET /api/v1/tasks/t1': {
            json: fakeTodoistTask({ content: `echo ${TOKEN}`, description: `"${JSON.stringify(TOKEN)}"` }),
        },
    });
    const client = createClient(fake.baseUrl);

    const task = await client(TodoistTaskGet, { id: 't1' });

    expect(task.content).toBe('echo [redacted]');
    expect(JSON.stringify(task)).not.toContain(TOKEN);
    expect(fake.requests[0]?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(fake.requests[0]?.headers.get('user-agent')).toBe('umbra-test/1.0');
});

test('a non-2xx status throws a TodoistError naming method, path and status, with the API error text and no token', async () => {
    const fake = startFake({
        'GET /api/v1/tasks/t1': { status: 403, json: { error: `Forbidden for ${TOKEN}`, http_code: 403 } },
    });

    const error = await catchTodoistError(createClient(fake.baseUrl)(TodoistTaskGet, { id: 't1' }));

    expect(error).toMatchObject({
        message: 'Todoist GET /api/v1/tasks/t1 failed: 403\nForbidden for [redacted]',
        status: 403,
    });
});

test('a refused connection throws a TodoistError with status 0 that carries no token', async () => {
    const error = await catchTodoistError(createClient(await getClosedTodoistUrl())(TodoistTaskGet, { id: 't1' }));

    expect(error.status).toBe(0);
    expect(error.message).toStartWith('Todoist GET /api/v1/tasks/t1 failed: no response');
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain(TOKEN);
});

test('a cursor returned twice fails instead of looping or returning a partial list', async () => {
    const fake = startFake({
        'GET /api/v1/tasks': request => ({
            json: { results: [fakeTodoistTask({ id: request.query.get('cursor') ?? 'first' })], next_cursor: 'same' },
        }),
    });

    const error = await catchTodoistError(fetchAllTodoistPages(createClient(fake.baseUrl), TodoistTaskList, {}));

    expect(error.message).toContain('the same page cursor twice');
    expect(fake.requests).toHaveLength(2);
});

test('a list running past 100 pages fails instead of running forever', async () => {
    const fake = startFake({
        'GET /api/v1/tasks': request => {
            const page = Number(request.query.get('cursor') ?? 0) + 1;
            return { json: { results: [fakeTodoistTask({ id: `t${page}` })], next_cursor: String(page) } };
        },
    });

    const error = await catchTodoistError(fetchAllTodoistPages(createClient(fake.baseUrl), TodoistTaskList, {}));

    expect(error.message).toBe('Todoist GET /api/v1/tasks failed: 200\nthe list ran past 100 pages');
    expect(fake.requests).toHaveLength(100);
});

function startFake(routes: Parameters<typeof startFakeTodoist>[0]) {
    const fake = startFakeTodoist(routes);
    fakes.push(fake);
    return fake;
}

function createClient(baseUrl: string) {
    const client = defineTodoistClient({ apiToken: API_TOKEN, baseUrl, userAgent: 'umbra-test/1.0' });
    return createContainer().resolve(client);
}

async function catchTodoistError(promise: Promise<unknown>): Promise<TodoistError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof TodoistError) {
            return error;
        }
        throw error;
    }
    throw new Error('Expected a TodoistError, the call succeeded');
}
