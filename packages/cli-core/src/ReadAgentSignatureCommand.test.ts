import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { createContainer } from '@nzyme/ioc/Container.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';

import { ReadAgentSignatureCommand } from './ReadAgentSignatureCommand.js';

let dir = '';

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'read-agent-signature-command-'));
    await mkdir(join(dir, 'projects', 'repo'), { recursive: true });
    await writeFile(
        join(dir, 'projects', 'repo', 'session-1.jsonl'),
        `${JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5' } })}\n`,
    );
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

function readSignature(env: Record<string, string>) {
    const container = createContainer();
    // Every agent variable set to nothing, so the agent running these tests does not leak in.
    container.set(EnvVariables, { CLAUDE_CONFIG_DIR: dir, CODEX_HOME: join(dir, 'codex'), ...env });
    return container.resolve(ReadAgentSignatureCommand)();
}

test('reads the agent from the environment of its shell', async () => {
    expect(await readSignature({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1' })).toBe(
        '🤖 Written by Claude Opus 5.5',
    );
});

test('a shell no agent runs is not signed', async () => {
    expect(await readSignature({})).toBeUndefined();
});
