import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';

import { afterEach, expect, spyOn, test } from 'bun:test';
import { Builtins, Cli } from 'clipanion';

import type { CommandContext } from '@nzyme/cli-core/Command.js';
import { RuntimeConfig } from '@nzyme/config/RuntimeConfig.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import type { FakeFireflies, FakeFirefliesHandler } from './__fixtures__/fakeFireflies.js';
import { startFakeFireflies } from './__fixtures__/fakeFireflies.js';
import type { FirefliesMeetingsJson } from './defineFirefliesMeetingsCommand.js';
import { defineFirefliesCommands } from './defineFirefliesCommands.js';
import type { FirefliesTranscript } from './FirefliesTypes.js';

const FIREFLIES_API_KEY = defineSecret('FIREFLIES_API_KEY');
const KEY_VALUE = 'fireflies-key-sentinel-9c1e';
const DAY = 24 * 60 * 60 * 1000;
const BASE_DATE = Date.UTC(2026, 10, 1, 9, 0);

const fakes: FakeFireflies[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
    await Promise.all(fakes.splice(0).map(fake => fake.stop()));
    await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

test('--help lists the three commands without an API key', async () => {
    const result = await run({ args: ['--help'], endpoint: 'http://127.0.0.1:1/graphql', key: false });

    expect(result.exitCode).toBe(0);
    const listed = [...result.stdout.matchAll(/^\s+nzyme fireflies ([a-z]+)\b/gm)].map(match => match[1]);
    expect(listed.toSorted()).toEqual(['delete', 'meetings', 'transcript']);
});

test('meetings pages past 50, asks only for the key owner’s meetings, and lists them newest first', async () => {
    // 53 meetings, one a day, served oldest first to prove the command sorts.
    const all = Array.from({ length: 53 }, (_, i) => meeting(i));
    const fake = start(request => {
        const skip = Number(request.variables.skip);
        const limit = Number(request.variables.limit);
        return Response.json({ data: { transcripts: all.slice(skip, skip + limit) } });
    });

    const result = await run({
        args: ['fireflies', 'meetings', '--since', '2026-11-01', '--json'],
        endpoint: fake.endpoint,
    });

    expect(result.exitCode).toBe(0);
    expect(fake.requests.map(request => request.variables.skip)).toEqual([0, 50]);
    expect(fake.requests[0]?.variables).toMatchObject({
        limit: 50,
        fromDate: new Date(2026, 10, 1).toISOString(),
    });
    expect(fake.requests[0]?.query).toContain('transcripts(mine: true');
    expect(fake.requests[0]?.authorization).toBe(`Bearer ${KEY_VALUE}`);

    const output = JSON.parse(result.stdout) as FirefliesMeetingsJson;
    expect(output.meetings).toHaveLength(53);
    expect(output.meetings[0]).toEqual({
        id: 'm52',
        title: 'Meeting 52',
        date: new Date(BASE_DATE + 52 * DAY).toISOString(),
        durationMinutes: 10.5,
        summaryReady: false,
        summaryStatus: 'processing',
    });
    expect(output.meetings[1]).toMatchObject({ id: 'm51', summaryReady: true, summaryStatus: 'processed' });
    expect(output.meetings.at(-1)?.id).toBe('m0');
    // 53 × 10.5 min
    expect(output.totalMinutes).toBe(556.5);
});

test('meetings prints one line per meeting and the stored total', async () => {
    const fake = start(() => Response.json({ data: { transcripts: [meeting(0), meeting(1)] } }));

    const result = await run({ args: ['fireflies', 'meetings'], endpoint: fake.endpoint });

    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    expect(result.exitCode).toBe(0);
    expect(fake.requests[0]?.variables).not.toHaveProperty('fromDate');
    expect(result.stdout).toBe(
        `m1\t${formatLocalDateTime(BASE_DATE + DAY, timeZone)}\t10.5\tprocessed\tMeeting 1\n` +
            `m0\t${formatLocalDateTime(BASE_DATE, timeZone)}\t10.5\tprocessed\tMeeting 0\n` +
            '# 2 meetings, 21 min\n',
    );
});

test('meetings rejects an impossible --since before any request', async () => {
    const fake = start(() => Response.json({ data: { transcripts: [] } }));

    const result = await run({ args: ['fireflies', 'meetings', '--since', '2026-02-30'], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(1);
    expect(fake.requests).toHaveLength(0);
});

test('transcript writes the Markdown document and prints only its path', async () => {
    const transcript: FirefliesTranscript = {
        ...meeting(0),
        sentences: [{ speaker_name: 'Anna', text: 'A secret plan.', start_time: 0 }],
    };
    const fake = start(() => Response.json({ data: { transcript } }));
    const path = join(await tempDir(), 'meetings', 'new.md');

    const result = await run({ args: ['fireflies', 'transcript', 'm0', '--to', path], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`${path}\n`);
    expect(fake.requests[0]?.variables).toEqual({ id: 'm0' });
    const content = await readFile(path, 'utf8');
    expect(content).toStartWith('# ');
    expect(content).toContain('Fireflies meeting: m0');
    expect(content).toContain('**Anna** [00:00]: A secret plan.');
});

test('transcript never overwrites an existing file', async () => {
    const fake = start(() => Response.json({ data: { transcript: meeting(0) } }));
    const path = join(await tempDir(), 'existing.md');
    await writeFile(path, 'edited by hand');

    const result = await run({ args: ['fireflies', 'transcript', 'm0', '--to', path], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain('already exists');
    expect(await readFile(path, 'utf8')).toBe('edited by hand');
    expect(fake.requests).toHaveLength(0);
});

test('transcript of an unknown meeting fails and writes nothing', async () => {
    const fake = start(() =>
        Response.json({
            data: { transcript: null },
            errors: [
                { message: 'Object not found', code: 'object_not_found', extensions: { code: 'object_not_found' } },
            ],
        }),
    );
    const path = join(await tempDir(), 'missing.md');

    const result = await run({ args: ['fireflies', 'transcript', 'nope', '--to', path], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain('Meeting nope not found.');
    expect(await Bun.file(path).exists()).toBe(false);
});

test('transcript of a meeting without sentences fails and writes nothing', async () => {
    for (const sentences of [[], null]) {
        const fake = start(() => Response.json({ data: { transcript: { ...meeting(0), sentences } } }));
        const path = join(await tempDir(), 'untranscribed.md');

        const result = await run({ args: ['fireflies', 'transcript', 'm0', '--to', path], endpoint: fake.endpoint });

        expect(result.exitCode).toBe(1);
        expect(result.errors).toContain('Meeting m0 is not transcribed yet.');
        expect(await Bun.file(path).exists()).toBe(false);
    }
});

test('delete sends the deletion and prints what was deleted', async () => {
    const fake = start(() => Response.json({ data: { deleteTranscript: meeting(3) } }));

    const result = await run({ args: ['fireflies', 'delete', 'm3'], endpoint: fake.endpoint });

    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    expect(result.exitCode).toBe(0);
    expect(fake.requests[0]?.query).toContain('deleteTranscript(id: $id)');
    expect(fake.requests[0]?.variables).toEqual({ id: 'm3' });
    expect(result.stdout).toBe(
        `Deleted\tm3\t${formatLocalDateTime(BASE_DATE + 3 * DAY, timeZone)}\t10.5 min\tMeeting 3\n`,
    );
});

test('a missing API key fails with the secret’s instruction and sends nothing', async () => {
    const fake = start(() => Response.json({ data: { transcripts: [] } }));

    const result = await run({ args: ['fireflies', 'meetings'], endpoint: fake.endpoint, key: false });

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain(
        'Secret FIREFLIES_API_KEY is not set. Store it with `secrets set FIREFLIES_API_KEY`',
    );
    expect(fake.requests).toHaveLength(0);
});

test('a rate-limited request waits until retryAfter and is sent again', async () => {
    const fake = start((_request, index) =>
        index === 0 ? rateLimited(Date.now() + 50) : Response.json({ data: { deleteTranscript: meeting(0) } }),
    );

    const result = await run({ args: ['fireflies', 'delete', 'm0'], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(0);
    expect(fake.requests).toHaveLength(2);
    expect(result.stdout).toStartWith('Deleted\tm0\t');
});

test('a rate limit that lifts beyond a minute fails at once, naming when requests resume', async () => {
    const resumeAt = Date.now() + 60 * 60 * 1000;
    const fake = start(() => rateLimited(resumeAt));

    const result = await run({ args: ['fireflies', 'delete', 'm0'], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(1);
    expect(fake.requests).toHaveLength(1);
    expect(result.errors).toContain(`requests resume at ${new Date(resumeAt).toISOString()}`);
});

test('a rejected API key fails with how to replace it, and the key never reaches the output', async () => {
    const fake = start(
        () =>
            new Response(
                JSON.stringify({
                    errors: [
                        { code: 'auth_failed', message: 'Recheck your API key', extensions: { code: 'auth_failed' } },
                    ],
                }),
                { status: 500, headers: { 'Content-Type': 'application/json' } },
            ),
    );

    const result = await run({ args: ['fireflies', 'meetings'], endpoint: fake.endpoint });

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain('Fireflies rejected the API key');
    expect(result.stdout + result.stderr + result.errors).not.toContain(KEY_VALUE);
});

function meeting(index: number): FirefliesTranscript {
    return {
        id: `m${index}`,
        title: `Meeting ${index}`,
        date: BASE_DATE + index * DAY,
        duration: 10.5,
        meeting_info: { summary_status: index === 52 ? 'processing' : 'processed' },
    };
}

function rateLimited(retryAfter: number) {
    return Response.json(
        {
            errors: [
                {
                    code: 'too_many_requests',
                    message: 'Too many requests',
                    extensions: { code: 'too_many_requests', status: 429, metadata: { retryAfter } },
                },
            ],
        },
        { status: 429 },
    );
}

function start(handler: FakeFirefliesHandler) {
    const fake = startFakeFireflies(handler);
    fakes.push(fake);
    return fake;
}

async function tempDir() {
    const dir = await mkdtemp(join(tmpdir(), 'fireflies-cli-'));
    tempDirs.push(dir);
    return dir;
}

/** Options of {@link run}. */
interface RunOptions {
    args: string[];
    endpoint: string;
    /** Whether the secret store holds the API key; true by default. */
    key?: boolean;
}

/** What a command run left behind. */
interface CommandResult {
    exitCode: number;
    stdout: string;
    stderr: string;
    /** What was reported through `console.error`: logs and the failure report. */
    errors: string;
}

/** Thrown in place of a real `process.exit`. */
class ProcessExited extends Error {}

/** Runs the Fireflies commands in-process through clipanion, under the binary name `nzyme`. */
async function run(options: RunOptions): Promise<CommandResult> {
    // Plain help whatever the environment says: CI sets FORCE_COLOR.
    const cli = new Cli<CommandContext>({ binaryName: 'nzyme', enableColors: false });
    for (const command of defineFirefliesCommands({ apiKey: FIREFLIES_API_KEY, endpoint: options.endpoint })) {
        cli.register(command);
    }

    cli.register(Builtins.HelpCommand);

    const container = createContainer();
    container.set(EnvVariables, {});
    container.set(RuntimeConfig, options.key === false ? {} : { FIREFLIES_API_KEY: KEY_VALUE });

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
        const code = await cli.run(options.args, {
            container,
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
