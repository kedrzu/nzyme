import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, spyOn, test } from 'bun:test';
import { Cli } from 'clipanion';

import type { CommandContext } from '@nzyme/cli-core/Command.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { defineInjectable } from '@nzyme/ioc/Injectable.js';
import { loadOpenApiSpec } from '@nzyme/openapi-cli/utils/loadOpenApiSpec.js';
import { renderComponent, renderOperation } from '@nzyme/openapi-cli/utils/renderOpenApiSpec.js';

import type { FakeTodoist, FakeTodoistHandler, FakeTodoistResponse } from './__fixtures__/fakeTodoist.js';
import { fakeTodoistTask, startFakeTodoist } from './__fixtures__/fakeTodoist.js';
import { defineTodoistCommands } from './defineTodoistCommands.js';
import type { TodoistCommandsOptions } from './defineTodoistCommands.js';
import type { TodoistActivityEvent, TodoistTask } from './TodoistTypes.js';

const TOKEN = 'todoist-token-sentinel-4b2d';

/** Every request a command may send: the no-delete guarantee, as method and path. */
const ALLOWED_REQUESTS = [
    /^GET \/api\/v1\/tasks$/,
    /^GET \/api\/v1\/tasks\/filter$/,
    /^GET \/api\/v1\/tasks\/[\w-]+$/,
    /^GET \/api\/v1\/tasks\/completed\/by_completion_date$/,
    /^GET \/api\/v1\/comments$/,
    /^GET \/api\/v1\/activities$/,
    /^GET \/api\/v1\/projects$/,
    /^GET \/api\/v1\/sections$/,
    /^GET \/api\/v1\/labels$/,
    /^GET \/api\/v1\/labels\/shared$/,
    /^POST \/api\/v1\/tasks$/,
    /^POST \/api\/v1\/tasks\/[\w-]+$/,
    /^POST \/api\/v1\/tasks\/[\w-]+\/move$/,
    /^POST \/api\/v1\/tasks\/[\w-]+\/close$/,
    /^POST \/api\/v1\/tasks\/[\w-]+\/reopen$/,
    /^POST \/api\/v1\/comments$/,
];

/** A recurring task: what `reschedule --date` must not turn into a one-off. */
const RECURRING = fakeTodoistTask({
    id: 't1',
    due: { date: '2026-12-20', string: 'co tydzień', lang: 'pl', is_recurring: true },
});

const fakes: FakeTodoist[] = [];

afterEach(async () => {
    await Promise.all(fakes.splice(0).map(fake => fake.stop()));
});

test('the command set is exactly the read and named write commands, with no generic write', () => {
    const paths = defineTodoistCommands({ apiToken: defineInjectable(() => TOKEN) }).flatMap(command =>
        (command.paths ?? []).map(path => path.join(' ')),
    );

    expect(paths.toSorted()).toEqual([
        'todoist activity',
        'todoist comment add',
        'todoist completed',
        'todoist get',
        'todoist projects',
        'todoist schema',
        'todoist sections',
        'todoist task add',
        'todoist task close',
        'todoist task move',
        'todoist task reopen',
        'todoist task reschedule',
        'todoist task show',
        'todoist task update',
        'todoist tasks',
    ]);
});

test.each([
    { args: ['tasks'] },
    { args: ['tasks', '--filter', 'today'] },
    { args: ['task', 'show', 't1'] },
    { args: ['completed', '--since', '2026-12-01'] },
    { args: ['activity', '--task', 't1'] },
    { args: ['projects'] },
    { args: ['sections'] },
    { args: ['get', '/api/v1/tasks'] },
    { args: ['task', 'add', 'Buy milk'] },
    { args: ['task', 'update', 't1', '--content', 'Buy oat milk', '--add-label', 'shop', '--remove-label', 'home'] },
    { args: ['task', 'reschedule', 't1', '--date', '2026-12-24'] },
    { args: ['task', 'reschedule', 't1', '--due', 'no date'] },
    { args: ['task', 'move', 't1', '--section', 's1'] },
    { args: ['task', 'close', 't1'] },
    { args: ['task', 'reopen', 't1'] },
    { args: ['comment', 'add', 't1', 'Done'] },
])('$args sends only allowlisted requests, never a delete, remove or archive', async ({ args }) => {
    const fake = startFake(allRoutes());

    const result = await run(fake, args);

    expect(result.exitCode).toBe(0);
    expect(fake.requests.length).toBeGreaterThan(0);
    for (const request of fake.requests) {
        const line = `${request.method} ${request.path}`;
        expect(ALLOWED_REQUESTS.some(pattern => pattern.test(line))).toBe(true);
        expect(request.method).not.toBe('DELETE');
        expect(line).not.toMatch(/delete|remove|archive/i);
    }
});

test.each([
    ['a path-traversing id', ['task', 'close', 'x/../../labels/shared/remove'], 'Todoist id'],
    ['--filter with --project', ['tasks', '--filter', 'today', '--project', 'p1'], '--filter cannot'],
    ['--due with --date', ['task', 'add', 'x', '--due', 'today', '--date', '2026-12-20'], 'not both'],
    ['an unknown priority', ['task', 'add', 'x', '--priority', '1'], 'p1, p2, p3 or p4'],
    ['a malformed date', ['task', 'reschedule', 't1', '--date', '20.12.2026'], 'YYYY-MM-DD'],
    ['no reschedule target', ['task', 'reschedule', 't1'], 'exactly one of --date and --due'],
    ['two move targets', ['task', 'move', 't1', '--project', 'p', '--section', 's'], 'exactly one of'],
    ['an update with nothing to change', ['task', 'update', 't1'], 'Nothing to update'],
    ['the same label added and removed', ['task', 'update', 't1', '--add-label', 'a', '--remove-label', 'a'], 'both'],
])('%s fails before any request, without resolving the token', async (_, args, message) => {
    const fake = startFake(allRoutes());

    const result = await run(fake, args);

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain(message);
    expect(fake.requests).toEqual([]);
    expect(result.tokenResolutions).toBe(0);
});

test.each([
    { args: ['/api/v1/templates/url', '--query', 'project_id=p1'] },
    { args: ['/api/v1/templates/file?project_id=p1'] },
    { args: ['/api/v1/backups'] },
    { args: ['/api/v1/backups/download', '--query', 'file=x'] },
    { args: ['/api/v1/tasks/../templates/url'] },
    { args: ['/api/v1/%74emplates/url'] },
])('get refuses $args before any request, without resolving the token', async ({ args }) => {
    const fake = startFake(allRoutes());

    const result = await run(fake, ['get', ...args]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('refused paths: /api/v1/templates, /api/v1/backups');
    expect(fake.requests).toEqual([]);
    expect(result.tokenResolutions).toBe(0);
});

test('under a multi-word prefix, schema, get and the typed commands all run', async () => {
    const fake = startFake(allRoutes());
    const options = { prefix: 'umbra todoist' };

    const results = [
        await run(fake, ['schema', '--search', 'tasks'], options),
        await run(fake, ['get', '/api/v1/projects'], options),
        await run(fake, ['tasks'], options),
    ];

    expect(results.map(result => result.exitCode)).toEqual([0, 0, 0]);
    expect(fake.requests.map(request => `${request.method} ${request.path}`)).toEqual([
        'GET /api/v1/projects',
        'GET /api/v1/tasks',
    ]);
});

test.each([
    ['tasks', ['tasks']],
    ['task add', ['task', 'add', 'x']],
    ['get', ['get', '/api/v1/tasks']],
])('%s never prints the token, on an echoing success or an HTTP error', async (_, args) => {
    const echoed = fakeTodoistTask({ content: `token ${TOKEN}`, description: TOKEN });
    const success = await run(
        startFake({
            'GET /api/v1/tasks': { json: { results: [echoed], next_cursor: null } },
            'POST /api/v1/tasks': { json: echoed },
        }),
        args,
    );
    const failure = await run(
        startFake({
            'GET /api/v1/tasks': { status: 401, json: { error: `Invalid token ${TOKEN}` } },
            'POST /api/v1/tasks': { status: 401, json: { error: `Invalid token ${TOKEN}` } },
        }),
        args,
    );

    expect(success.exitCode).toBe(0);
    expect(success.stdout).toContain('[redacted]');
    expect(failure.exitCode).toBe(1);
    for (const output of [success, failure].flatMap(result => [result.stdout, result.stderr, result.errors])) {
        expect(output).not.toContain(TOKEN);
    }
});

test('a write command reports an HTTP failure with method, path, status and the API error text', async () => {
    const fake = startFake({ 'POST /api/v1/tasks/t9/close': { status: 404, json: { error: 'Task not found' } } });

    const result = await run(fake, ['task', 'close', 't9']);

    expect(result.exitCode).toBe(1);
    expect(result.errors).toMatch(/Todoist POST \/api\/v1\/tasks\/t9\/close failed: 404\n.*Task not found/);
});

test('task add maps p1 to the API priority 4, sends --date as due_date, and prints the task with p1', async () => {
    const fake = startFake({
        ...labelRoutes(['home'], []),
        'POST /api/v1/tasks': request => ({
            json: fakeTodoistTask({
                id: 'n1',
                content: 'Pay rent',
                priority: 4,
                labels: ['home'],
                due: null,
                ...dueOf(request.body),
            }),
        }),
    });

    const result = await run(fake, [
        'task',
        'add',
        'Pay rent',
        '--priority',
        'p1',
        '--date',
        '2026-12-20',
        '--label',
        'home',
    ]);

    expect(fake.requests.at(-1)?.body).toEqual({
        content: 'Pay rent',
        labels: ['home'],
        priority: 4,
        due_date: '2026-12-20',
    });
    expect(result).toMatchObject({ exitCode: 0, stdout: 'n1\tp1\t2026-12-20\tPay rent\t#inbox @home\n' });
});

test('task add sends a date-time --date as due_datetime and --due as due_string', async () => {
    const fake = startFake({ 'POST /api/v1/tasks': { json: fakeTodoistTask() } });

    await run(fake, ['task', 'add', 'a', '--date', '2026-12-20T09:30:00Z']);
    await run(fake, ['task', 'add', 'b', '--due', 'every monday']);

    expect(fake.requests.map(request => request.body)).toEqual([
        { content: 'a', due_datetime: '2026-12-20T09:30:00Z' },
        { content: 'b', due_string: 'every monday' },
    ]);
});

test('task reschedule --date on a recurring task resends its schedule and language, so the recurrence stays', async () => {
    const fake = startFake({
        'GET /api/v1/tasks/t1': { json: RECURRING },
        'POST /api/v1/tasks/t1': { json: RECURRING },
    });

    const result = await run(fake, ['task', 'reschedule', 't1', '--date', '2026-12-24']);

    expect(result.exitCode).toBe(0);
    expect(fake.requests.at(-1)?.body).toEqual({ due_string: 'co tydzień', due_lang: 'pl', due_date: '2026-12-24' });
    expect(result.stdout).toBe('t1\tp4\t2026-12-20 (co tydzień)\tBuy milk\t#inbox\n');
});

test('task reschedule --date on a one-off task sends only the date', async () => {
    const oneOff = fakeTodoistTask({ due: { date: '2026-12-20', string: '20 gru', lang: 'pl', is_recurring: false } });
    const fake = startFake({ 'GET /api/v1/tasks/t1': { json: oneOff }, 'POST /api/v1/tasks/t1': { json: oneOff } });

    await run(fake, ['task', 'reschedule', 't1', '--date', '2026-12-24']);

    expect(fake.requests.at(-1)?.body).toEqual({ due_date: '2026-12-24' });
});

test.each([{ option: ['--due', 'tomorrow'] }, { option: ['--date', '2026-12-20'] }])(
    'task update has no $option.0 option',
    async ({ option }) => {
        const fake = startFake(allRoutes());

        const result = await run(fake, ['task', 'update', 't1', ...option]);

        expect(result.exitCode).toBe(1);
        expect(fake.requests).toEqual([]);
    },
);

test('task update edits labels against the current set without dropping others', async () => {
    const fake = startFake({
        ...labelRoutes(['home', 'next'], ['waiting']),
        'GET /api/v1/tasks/t1': { json: fakeTodoistTask({ labels: ['home', 'manual', 'next'] }) },
        'POST /api/v1/tasks/t1': { json: fakeTodoistTask() },
    });

    const result = await run(fake, [
        'task',
        'update',
        't1',
        '--add-label',
        'waiting',
        '--add-label',
        'home',
        '--remove-label',
        'next',
    ]);

    expect(result.exitCode).toBe(0);
    expect(fake.requests.at(-1)?.body).toEqual({ labels: ['home', 'manual', 'waiting'] });
});

test.each([
    { args: ['task', 'add', 'x', '--label', 'home', '--label', 'wating'] },
    { args: ['task', 'update', 't1', '--add-label', 'wating', '--add-label', 'Home'] },
])('$args.0 $args.1 refuses a label the account does not have, before any write', async ({ args }) => {
    const fake = startFake(allRoutes());

    const result = await run(fake, args);

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain('Unknown label wating');
    expect(result.errors).toContain('Existing labels: home, shop, errands.');
    expect(fake.requests.map(request => request.method)).not.toContain('POST');
});

test('task close prints closed for a completed task and advanced with the next date for a recurring one', async () => {
    const closed = await run(
        startFake({
            'POST /api/v1/tasks/t1/close': {},
            'GET /api/v1/tasks/t1': { json: fakeTodoistTask({ checked: true }) },
        }),
        ['task', 'close', 't1'],
    );
    const advanced = await run(
        startFake({
            'POST /api/v1/tasks/t1/close': {},
            'GET /api/v1/tasks/t1': { json: { ...RECURRING, due: { ...RECURRING.due, date: '2026-12-27' } } },
        }),
        ['task', 'close', 't1'],
    );

    expect(closed).toMatchObject({ exitCode: 0, stdout: 'closed t1\n' });
    expect(advanced).toMatchObject({ exitCode: 0, stdout: 'advanced t1 2026-12-27 (co tydzień)\n' });
});

test('comment add appends the footer after a blank line, and nothing when none is configured', async () => {
    const routes = { 'POST /api/v1/comments': { json: { id: 'c1', content: '', posted_at: null } } };
    const withFooter = startFake(routes);
    const withoutFooter = startFake(routes);

    const result = await run(withFooter, ['comment', 'add', 't1', 'Paid'], { commentFooter: '— umbra' });
    await run(withoutFooter, ['comment', 'add', 't1', 'Paid']);

    expect(result.stdout).toBe('c1\tt1\n');
    expect(withFooter.requests[0]?.body).toEqual({ task_id: 't1', content: 'Paid\n\n— umbra' });
    expect(withoutFooter.requests[0]?.body).toEqual({ task_id: 't1', content: 'Paid' });
});

test.each([
    { args: ['tasks'], route: 'GET /api/v1/tasks', key: 'results', column: 0, item: taskItem },
    {
        args: ['completed', '--since', '2026-12-01'],
        route: 'GET /api/v1/tasks/completed/by_completion_date',
        key: 'items',
        column: 1,
        item: taskItem,
    },
    { args: ['activity'], route: 'GET /api/v1/activities', key: 'results', column: 2, item: activityEvent },
])('$args.0 prints every item of three pages chained by next_cursor', async ({ args, route, key, column, item }) => {
    const pages: Record<string, { items: (TodoistTask | TodoistActivityEvent)[]; next: string | null }> = {
        '': { items: [item('a1'), item('a2')], next: 'c2' },
        c2: { items: [item('b1')], next: 'c3' },
        c3: { items: [item('c1')], next: null },
    };
    const handler: FakeTodoistHandler = request => {
        const page = pages[request.query.get('cursor') ?? ''];
        return { json: { [key]: page?.items, next_cursor: page?.next } };
    };
    const fake = startFake({ [route]: handler });

    const result = await run(fake, [...args]);

    expect(result.exitCode).toBe(0);
    const ids = result.stdout
        .trimEnd()
        .split('\n')
        .map(line => line.split('\t')[column]?.replace(/^item:/, ''));
    expect(ids).toEqual(['a1', 'a2', 'b1', 'c1']);
    expect(fake.requests.map(request => request.query.get('limit'))).toEqual(['200', '200', '200']);
});

test('completed sends the window as instants, a bare --until including its whole day', async () => {
    const fake = startFake({
        'GET /api/v1/tasks/completed/by_completion_date': { json: { items: [], next_cursor: null } },
    });

    await run(fake, ['completed', '--since', '2026-12-01', '--until', '2026-12-07']);

    expect(fake.requests[0]?.query.get('since')).toBe('2026-12-01T00:00:00.000Z');
    expect(fake.requests[0]?.query.get('until')).toBe('2026-12-08T00:00:00.000Z');
});

test('activity --task asks for the task and its comments, and prints date, event, object, initiator, client and content', async () => {
    const fake = startFake({
        'GET /api/v1/activities': { json: { results: [activityEvent('t1')], next_cursor: null } },
    });

    const result = await run(fake, ['activity', '--task', 't1', '--event', 'updated']);

    expect(fake.requests[0]?.query.get('parent_item_id')).toBe('t1');
    expect(fake.requests[0]?.query.get('include_parent_object')).toBe('true');
    expect(fake.requests[0]?.query.get('event_type')).toBe('updated');
    expect(result.stdout).toBe('2026-12-10T08:00:00Z\tupdated\titem:t1\t42\tumbra/1.0\tBuy milk\n');
});

test('tasks --filter sends the filter query and prints due dates with their recurrence', async () => {
    const fake = startFake({ 'GET /api/v1/tasks/filter': { json: { results: [RECURRING], next_cursor: null } } });

    const result = await run(fake, ['tasks', '--filter', 'today | overdue']);

    expect(fake.requests[0]?.query.get('query')).toBe('today | overdue');
    expect(result.stdout).toBe('t1\tp4\t2026-12-20 (co tydzień)\tBuy milk\t#inbox\n');
});

test('task show prints the task block, the full description and every comment', async () => {
    const fake = startFake({
        'GET /api/v1/tasks/t1': { json: fakeTodoistTask({ description: 'Line one\nLine two', labels: ['home'] }) },
        'GET /api/v1/comments': {
            json: {
                results: [{ id: 'c1', content: 'First\nsecond line', posted_at: '2026-12-02T10:00:00Z' }],
                next_cursor: null,
            },
        },
    });

    const result = await run(fake, ['task', 'show', 't1']);

    expect(fake.requests[1]?.query.get('task_id')).toBe('t1');
    expect(result.stdout).toBe(
        [
            'id: t1',
            'status: open',
            'content: Buy milk',
            'priority: p4',
            'due: -',
            'project: inbox',
            'labels: home',
            'added: 2026-12-01T10:00:00Z',
            '',
            'description:',
            'Line one',
            'Line two',
            '',
            'comment c1\t2026-12-02T10:00:00Z',
            'First',
            'second line',
            '',
        ].join('\n'),
    );
});

test('every operation and component of the committed spec renders', () => {
    const spec = loadOpenApiSpec(fileURLToPath(new URL('../openapi.json', import.meta.url)));

    expect(spec.operations.length).toBeGreaterThan(50);
    for (const operation of spec.operations) {
        expect(renderOperation({ spec, operation })).toContain(operation.operationId);
    }
    for (const [name, schema] of Object.entries(spec.schemas)) {
        expect(renderComponent(name, schema)).toStartWith(`${name}:`);
    }
});

/** Answers every allowlisted request with a plausible body. */
function allRoutes(): Record<string, FakeTodoistResponse> {
    const task = { json: fakeTodoistTask({ labels: ['home'] }) };
    const page = (items: unknown[]) => ({ json: { results: items, next_cursor: null } });
    return {
        'GET /api/v1/tasks': page([fakeTodoistTask()]),
        'GET /api/v1/tasks/filter': page([fakeTodoistTask()]),
        'GET /api/v1/tasks/t1': task,
        'GET /api/v1/tasks/completed/by_completion_date': { json: { items: [fakeTodoistTask()], next_cursor: null } },
        'GET /api/v1/comments': page([]),
        'GET /api/v1/activities': page([activityEvent('t1')]),
        'GET /api/v1/projects': page([{ id: 'p1', name: 'Inbox', parent_id: null }]),
        'GET /api/v1/sections': page([{ id: 's1', project_id: 'p1', name: 'Next' }]),
        ...labelRoutes(['home', 'shop'], ['errands']),
        'POST /api/v1/tasks': task,
        'POST /api/v1/tasks/t1': task,
        'POST /api/v1/tasks/t1/move': task,
        'POST /api/v1/tasks/t1/close': {},
        'POST /api/v1/tasks/t1/reopen': {},
        'POST /api/v1/comments': { json: { id: 'c1', content: 'Done', posted_at: null } },
    };
}

/** Answers the label lists with these personal and shared label names. */
function labelRoutes(personal: string[], shared: string[]): Record<string, FakeTodoistResponse> {
    return {
        'GET /api/v1/labels': {
            json: { results: personal.map((name, index) => ({ id: `l${index}`, name })), next_cursor: null },
        },
        'GET /api/v1/labels/shared': { json: { results: shared, next_cursor: null } },
    };
}

function taskItem(id: string): TodoistTask {
    return fakeTodoistTask({ id });
}

function activityEvent(id: string): TodoistActivityEvent {
    return {
        event_date: '2026-12-10T08:00:00Z',
        event_type: 'updated',
        object_type: 'item',
        object_id: id,
        initiator_id: '42',
        extra_data: { content: 'Buy milk', client: 'umbra/1.0' },
    };
}

/** The due a created task gets from the request body's `due_date`, as the API would set it. */
function dueOf(body: unknown): Partial<TodoistTask> {
    const date = typeof body === 'object' && body !== null && 'due_date' in body ? String(body.due_date) : null;
    return date ? { due: { date, string: date, lang: 'en', is_recurring: false } } : {};
}

function startFake(routes: Record<string, FakeTodoistResponse | FakeTodoistHandler>) {
    const fake = startFakeTodoist(routes);
    fakes.push(fake);
    return fake;
}

/** What a command run left behind. */
interface CommandResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    /** What was reported through `console.error`: the failure report of `Command.catch`. */
    errors: string;
    /** How many times the token was resolved. */
    tokenResolutions: number;
}

/** Thrown in place of a real `process.exit`. */
class ProcessExited extends Error {}

/** Runs the Todoist commands in-process through clipanion against the fake. */
async function run(
    fake: FakeTodoist,
    args: readonly string[],
    options: Partial<TodoistCommandsOptions> = {},
): Promise<CommandResult> {
    let tokenResolutions = 0;
    const apiToken = defineInjectable(() => {
        tokenResolutions++;
        return TOKEN;
    });

    const cli = new Cli<CommandContext>({ binaryName: 'nzyme', enableColors: false });
    for (const command of defineTodoistCommands({ apiToken, baseUrl: fake.baseUrl, ...options })) {
        cli.register(command);
    }

    let errors = '';
    const exitCodes: (number | string | null | undefined)[] = [];
    const spies = [
        // Recorded, not performed: the base `Command.catch` exits 1 after reporting an error.
        spyOn(process, 'exit').mockImplementation(code => {
            exitCodes.push(code);
            throw new ProcessExited();
        }),
        spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
            errors += values.map(value => (typeof value === 'string' ? value : JSON.stringify(value))).join(' ') + '\n';
        }),
    ];

    const stdout = collect();
    const stderr = collect();
    try {
        const code = await cli.run([...(options.prefix ?? 'todoist').split(' '), ...args], {
            container: createContainer(),
            stdin: Readable.from(['']),
            stdout: stdout.stream,
            stderr: stderr.stream,
        });

        const exited = exitCodes[0];
        return {
            exitCode: typeof exited === 'number' ? exited : code,
            stdout: stdout.text(),
            stderr: stderr.text(),
            errors,
            tokenResolutions,
        };
    } finally {
        for (const spy of spies) {
            spy.mockRestore();
        }
    }
}

function collect() {
    const stream = new PassThrough();
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    return { stream, text: () => chunks.join('') };
}
