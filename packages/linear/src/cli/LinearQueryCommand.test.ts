import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';

import type { CommandContext } from '@nzyme/cli-core/Command.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';
import { defineService } from '@nzyme/ioc/Service.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';
import type { SecretStore } from '@nzyme/secrets/SecretStore.js';
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { Cli } from 'clipanion';
import { parse, print } from 'graphql';

import { defineLinearAuth } from '../auth/defineLinearAuth.js';
import { defineLinearQueryCommand } from './LinearQueryCommand.js';
import { defineLinearApiCommands } from './defineLinearApiCommands.js';
import type { LinearApiCommandsOptions } from './defineLinearApiCommands.js';

const FAKE_TOKEN = 'lin_api_must-never-be-printed';
const OAUTH_TOKEN = 'lin_oauth_must-never-be-printed';
const LINEAR_SESSION = defineSecret('LINEAR_SESSION');
const originalFetch = globalThis.fetch;

interface RecordedRequest {
    url: string;
    headers: Record<string, string>;
    body: unknown;
}

let fakePaseo = '';
let fakePaseoDir = '';

beforeAll(async () => {
    // A stand-in for the Paseo CLI: answers `inspect <id> --json` like the real one, and only for that.
    fakePaseoDir = await mkdtemp(join(tmpdir(), 'linear-query-paseo-'));
    fakePaseo = join(fakePaseoDir, 'paseo');
    await writeFile(
        fakePaseo,
        '#!/bin/sh\n[ "$1 $2 $3" = "inspect agent-1 --json" ] || exit 1\necho \'{"Id":"agent-1","Model":"claude-opus-5-5"}\'\n',
    );
    await chmod(fakePaseo, 0o755);
});

afterAll(async () => {
    await rm(fakePaseoDir, { recursive: true, force: true });
});

afterEach(() => {
    globalThis.fetch = originalFetch;
});

test('success prints exactly the compact data as one line, and sends the token in the header only', async () => {
    const requests = stubFetch(Response.json({ data: { viewer: { name: 'Ada', tags: [1, 2] } } }));

    const result = await runQuery(['{ viewer { name } }']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`${JSON.stringify({ viewer: { name: 'Ada', tags: [1, 2] } })}\n`);
    expect(result.stderr).toBe('');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.linear.app/graphql');
    expect(requests[0]?.headers.authorization).toBe(FAKE_TOKEN);
    expect(requests[0]?.headers['content-type']).toBe('application/json');
    expect(requests[0]?.body).toEqual({ query: '{ viewer { name } }' });
});

// The `task` commands' config may carry an OAuth access token instead of a key; Linear takes it only as `Bearer`.
test('a linear config with an access token sends it as Bearer', async () => {
    const requests = stubFetch(Response.json({ data: { viewer: { name: 'Ada' } } }));

    const result = await runQuery(['{ viewer { name } }'], '', {
        prefix: 'linear',
        linear: { accessToken: FAKE_TOKEN },
    });

    expect(result.exitCode).toBe(0);
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${FAKE_TOKEN}`);
});

test('--vars are sent as variables', async () => {
    const requests = stubFetch(Response.json({ data: { issue: null } }));

    await runQuery(['query($id: String!) { issue(id: $id) { id } }', '--vars', '{"id":"HLD-1"}']);

    expect(requests[0]?.body).toEqual({
        query: 'query($id: String!) { issue(id: $id) { id } }',
        variables: { id: 'HLD-1' },
    });
});

test('invalid --vars exits non-zero without sending a request', async () => {
    const requests = stubFetch(Response.json({ data: {} }));

    for (const vars of ['{not json', '[1]', '"text"']) {
        const result = await runQuery(['{ viewer { id } }', '--vars', vars]);

        expect(result.exitCode).toBe(2);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain('--vars');
    }
    expect(requests).toHaveLength(0);
});

test('`-` reads the query from stdin', async () => {
    const requests = stubFetch(Response.json({ data: { ok: true } }));

    const result = await runQuery(['-'], 'query {\n  viewer { name }\n}\n');

    expect(result.exitCode).toBe(0);
    expect(requests[0]?.body).toEqual({ query: 'query {\n  viewer { name }\n}\n' });
});

test('GraphQL errors exit 1 with Linear messages on stderr and nothing on stdout', async () => {
    stubFetch(Response.json({ errors: [{ message: 'Cannot query field "x"' }, { message: 'Second problem' }] }));

    const result = await runQuery(['{ x }']);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Cannot query field "x"\nSecond problem');
});

test('errors next to partial data still exit 1, and stderr says the data is partial', async () => {
    stubFetch(Response.json({ data: { issue: null }, errors: [{ message: 'Entity not found' }] }));

    const result = await runQuery(['{ issue(id: "x") { id } }']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Entity not found');
    expect(result.stderr).toContain('partial data');
});

test('an HTTP 400 with GraphQL errors reports those messages', async () => {
    stubFetch(Response.json({ errors: [{ message: 'Syntax Error' }] }, { status: 400 }));

    const result = await runQuery(['{']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Syntax Error');
});

test('HTTP failures are never success: 500 and 401, with a JSON body or without', async () => {
    const failures = [
        new Response('upstream exploded', { status: 500 }),
        Response.json({ data: { viewer: { name: 'looks fine' } } }, { status: 401 }),
        Response.json({}, { status: 401 }),
    ];

    for (const failure of failures) {
        stubFetch(failure);

        const result = await runQuery(['{ viewer { name } }']);

        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain('HTTP');
    }
});

test('a 200 with a non-JSON body is not success', async () => {
    stubFetch(new Response('<html>gateway</html>', { status: 200 }));

    const result = await runQuery(['{ viewer { name } }']);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('non-JSON');
});

test('a network error exits 1', async () => {
    globalThis.fetch = Object.assign(() => Promise.reject(new Error('connect ECONNREFUSED')), {
        preconnect: originalFetch.preconnect,
    });

    const result = await runQuery(['{ viewer { name } }']);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('ECONNREFUSED');
});

test('the token never reaches stdout or stderr, on success or failure', async () => {
    const responses = [
        Response.json({ data: { a: 1 } }),
        Response.json({ errors: [{ message: 'nope' }] }),
        new Response('x', { status: 500 }),
    ];

    for (const response of responses) {
        stubFetch(response);

        const result = await runQuery(['{ a }']);

        expect(result.stdout).not.toContain(FAKE_TOKEN);
        expect(result.stderr).not.toContain(FAKE_TOKEN);
    }
});

test('with auth the header is Bearer and the access token from the stored sign-in', async () => {
    const requests = stubFetch(Response.json({ data: { viewer: { name: 'Ada' } } }));
    const auth = createAuth({
        LINEAR_SESSION: JSON.stringify({
            accessToken: OAUTH_TOKEN,
            refreshToken: 'refresh-sentinel',
            expiresAt: Date.now() + 2 * 60 * 60 * 1000,
        }),
    });

    const result = await runQuery(['{ viewer { name } }'], '', { prefix: 'linear', auth });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`${JSON.stringify({ viewer: { name: 'Ada' } })}\n`);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${OAUTH_TOKEN}`);
    expect(result.stderr).not.toContain(OAUTH_TOKEN);
});

test('with auth and no sign-in stored it exits 1 with the one sign-in line on stderr, nothing on stdout, no request', async () => {
    const requests = stubFetch(Response.json({ data: {} }));
    const auth = createAuth({});

    const result = await runQuery(['{ viewer { name } }'], '', { prefix: 'linear', auth });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('No Linear sign-in is stored — run `bun linear auth`, then retry\n');
    expect(requests).toHaveLength(0);
});

/** The environment of a Paseo-run Claude Code agent. */
function agentEnv(): Record<string, string> {
    return { CLAUDECODE: '1', PASEO_AGENT_ID: 'agent-1', PASEO_CLI: fakePaseo };
}

const COMMENT_MUTATION = 'mutation($b: String!) { commentCreate(input: { issueId: "X-1", body: $b }) { success } }';

test('run by a person, a mutation is sent exactly as given', async () => {
    const requests = stubFetch(Response.json({ data: { commentCreate: { success: true } } }));

    const result = await runQuery([COMMENT_MUTATION, '--vars', '{"b":"Hi"}'], '', undefined, {
        PASEO_CLI: fakePaseo,
    });

    expect(result.exitCode).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({ query: COMMENT_MUTATION, variables: { b: 'Hi' } });
});

test('run by an agent, a query is sent unchanged with no extra request', async () => {
    const requests = stubFetch(Response.json({ data: { issue: { description: 'D' } } }));
    const query = 'query($id: String!) { issue(id: $id) { description } }';

    const result = await runQuery([query, '--vars', '{"id":"X-1"}'], '', undefined, agentEnv());

    expect(result.exitCode).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({ query, variables: { id: 'X-1' } });
});

test('run by an agent, a comment gets the marker with the person and the model, and stdout only the data', async () => {
    const requests = stubFetch(
        Response.json({ data: { viewer: { name: 'Ada Lovelace' } } }),
        Response.json({ data: { commentCreate: { success: true } } }),
    );

    const result = await runQuery([COMMENT_MUTATION, '--vars', '{"b":"Hi"}'], '', undefined, agentEnv());

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`${JSON.stringify({ commentCreate: { success: true } })}\n`);
    expect(result.stderr).toBe('');
    expect(requests).toHaveLength(2);
    expect(requests[0]?.body).toEqual({ query: '{ viewer { name } }' });
    expect(requests[0]?.headers.authorization).toBe(FAKE_TOKEN);
    expect(requests[1]?.body).toEqual({
        query: COMMENT_MUTATION,
        variables: { b: 'Hi\n\n🤖 AI agent writing on behalf of Ada Lovelace (claude-opus-5-5)' },
    });
});

test('a Paseo agent that is not Claude Code (Codex) is an agent too', async () => {
    const requests = stubFetch(
        Response.json({ data: { viewer: { name: 'Ada Lovelace' } } }),
        Response.json({ data: { issueCreate: { success: true } } }),
    );
    const query = 'mutation { issueCreate(input: { teamId: "t", title: "T" }) { success } }';

    const result = await runQuery([query], '', undefined, { PASEO_AGENT_ID: 'agent-1', PASEO_CLI: fakePaseo });

    expect(result.exitCode).toBe(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.body).toEqual({
        query: print(
            parse(
                'mutation { issueCreate(input: { teamId: "t", title: "T", description: "🤖 AI agent writing on behalf of Ada Lovelace (claude-opus-5-5)" }) { success } }',
            ),
        ),
    });
});

test('run by an agent without Paseo, the marker names the person without a model', async () => {
    const envs: Record<string, string>[] = [
        { CLAUDECODE: '1' },
        { ...agentEnv(), PASEO_CLI: join(fakePaseoDir, 'missing') },
    ];
    for (const env of envs) {
        const requests = stubFetch(
            Response.json({ data: { viewer: { name: 'Ada Lovelace' } } }),
            Response.json({ data: { commentCreate: { success: true } } }),
        );

        const result = await runQuery([COMMENT_MUTATION, '--vars', '{"b":"Hi"}'], '', undefined, env);

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe(`${JSON.stringify({ commentCreate: { success: true } })}\n`);
        expect(requests[1]?.body).toEqual({
            query: COMMENT_MUTATION,
            variables: { b: 'Hi\n\n🤖 AI agent writing on behalf of Ada Lovelace' },
        });
    }
});

test('run by an agent, a failed viewer lookup sends the mutation unmarked and still succeeds', async () => {
    const requests = stubFetch(
        new Response('upstream exploded', { status: 500 }),
        Response.json({ data: { commentCreate: { success: true } } }),
    );

    const result = await runQuery([COMMENT_MUTATION, '--vars', '{"b":"Hi"}'], '', undefined, agentEnv());

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`${JSON.stringify({ commentCreate: { success: true } })}\n`);
    expect(result.stderr).toBe('');
    expect(requests[1]?.body).toEqual({ query: COMMENT_MUTATION, variables: { b: 'Hi' } });
});

test('defineLinearApiCommands registers `linear auth` with auth only', () => {
    const paths = (options: LinearApiCommandsOptions) =>
        defineLinearApiCommands(options).flatMap(command => (command.paths ?? []).map(path => path.join(' ')));

    expect(paths({ prefix: 'linear', auth: createAuth({}) })).toEqual(['linear query', 'linear schema', 'linear auth']);
    expect(paths({ prefix: 'linear', linear: { apiToken: FAKE_TOKEN } })).toEqual(['linear query', 'linear schema']);
});

/** The auth unit over an in-memory store holding `stored`. */
function createAuth(stored: Record<string, string>) {
    const store: SecretStore = {
        id: 'fake:personal',
        readAll: () => Promise.resolve(new Map(Object.entries(stored))),
        write: () => Promise.resolve(),
    };
    return defineLinearAuth({
        store: defineService<SecretStore>({ name: 'TestLinearStore', setup: () => store }),
        token: LINEAR_SESSION,
        clientId: 'client-1',
        scopes: ['read', 'write'],
        redirectUri: 'http://localhost:8761/callback',
        signInCommand: 'bun linear auth',
    });
}

/** Answers each request with the next response, the last one repeated. */
function stubFetch(...responses: [Response, ...Response[]]): RecordedRequest[] {
    const requests: RecordedRequest[] = [];
    const queue = [...responses];
    globalThis.fetch = Object.assign(
        (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
            const headers = new Headers(init?.headers);
            requests.push({
                url: typeof input === 'string' ? input : '',
                headers: Object.fromEntries(headers.entries()),
                body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
            });
            const response = queue.length > 1 ? queue.shift() : queue[0];
            return Promise.resolve(response ?? responses[0]);
        },
        { preconnect: originalFetch.preconnect },
    );
    return requests;
}

async function runQuery(
    args: string[],
    stdin = '',
    options?: LinearApiCommandsOptions,
    env: Record<string, string> = {},
) {
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();
    let stdout = '';
    let stderr = '';
    stdoutStream.on('data', chunk => {
        stdout += String(chunk);
    });
    stderrStream.on('data', chunk => {
        stderr += String(chunk);
    });

    const container = createContainer();
    container.set(EnvVariables, env);

    const cli = new Cli<CommandContext>({ binaryName: 'healed', enableColors: false });
    cli.register(defineLinearQueryCommand(options ?? { prefix: 'linear', linear: { apiToken: FAKE_TOKEN } }));

    const exitCode = await cli.run(['linear', 'query', ...args], {
        container,
        stdin: Readable.from([stdin]),
        stdout: stdoutStream,
        stderr: stderrStream,
    });
    return { exitCode, stdout, stderr };
}
