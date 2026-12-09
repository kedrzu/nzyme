import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { createContainer } from '@nzyme/ioc/Container.js';
import { EnvVariables } from '@nzyme/ioc/helpers/EnvVariables.js';

import { ResolveAgentCommand } from './ResolveAgentCommand.js';

const CODEX_THREAD = '01a25ae4-f264-7c51-9310-580bcbc82021';
const CLAUDE_SESSION = 'd3915026-eb05-4978-b2dd-403709db1f64';

let dir = '';
let paseo = '';
let codexHome = '';
let claudeConfigDir = '';

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'resolve-agent-command-'));

    // A stand-in for the Paseo CLI: `inspect <id> --json` answers per agent id, like the real one.
    paseo = join(dir, 'paseo');
    await writeFile(
        paseo,
        [
            '#!/bin/sh',
            '[ "$1 $3" = "inspect --json" ] || exit 2',
            'case "$2" in',
            `  claude) echo '{"Id":"claude","Model":"claude-opus-5-5"}' ;;`,
            `  gpt) echo '{"Id":"gpt","Model":"gpt-5.4"}' ;;`,
            `  garbage) echo 'not json' ;;`,
            `  nomodel) echo '{"Id":"nomodel"}' ;;`,
            '  *) echo "agent not found" >&2; exit 1 ;;',
            'esac',
            '',
        ].join('\n'),
    );
    await chmod(paseo, 0o755);

    // Codex's sessions, as Codex lays them out: one folder per day, the thread id ending the file name.
    codexHome = join(dir, 'codex');
    const today = join(codexHome, 'sessions', '2026', '12', '09');
    const earlier = join(codexHome, 'sessions', '2026', '11', '30');
    await mkdir(today, { recursive: true });
    await mkdir(earlier, { recursive: true });
    await writeFile(join(today, 'rollout-2026-12-09T10-00-00-another-thread.jsonl'), turn('gpt-5.1'));
    await writeFile(
        join(earlier, `rollout-2026-11-30T14-01-23-${CODEX_THREAD}.jsonl`),
        jsonLines([
            { type: 'session_meta', payload: { id: CODEX_THREAD } },
            { type: 'turn_context', payload: { model: 'gpt-5.4' } },
            { type: 'turn_context', payload: { model: 'gpt-5.6-luna', collaboration_mode: { model: 'other' } } },
            { type: 'response_item', payload: { type: 'message', content: 'Done.' } },
        ]),
    );

    // Claude Code's transcripts: one folder per project, the session id naming the file.
    claudeConfigDir = join(dir, 'claude');
    await mkdir(join(claudeConfigDir, 'projects', '-Users-ada-other'), { recursive: true });
    await mkdir(join(claudeConfigDir, 'projects', '-Users-ada-repo'), { recursive: true });
    await writeFile(
        join(claudeConfigDir, 'projects', '-Users-ada-repo', `${CLAUDE_SESSION}.jsonl`),
        jsonLines([
            { type: 'assistant', message: { model: 'claude-sonnet-4-5', content: [] } },
            { type: 'assistant', message: { model: 'claude-opus-5-5', content: [] } },
            // A subagent started from a tool call: its model is in the input, not the agent's own.
            {
                type: 'assistant',
                message: {
                    model: 'claude-opus-5-5',
                    content: [{ type: 'tool_use', name: 'Agent', input: { model: 'haiku' } }],
                },
            },
            { type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(200_000) }] } },
            { type: 'assistant', message: { model: '<synthetic>', content: [] } },
            { type: 'progress', data: { model: 'sonnet' } },
        ]),
    );
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

/** The agent the shell names, from `env` over a shell no agent runs: every agent variable the container reads is set or defaulted here, so the agent running these tests does not leak in. */
function resolve(
    env: Record<string, string> = {},
    paths: { codexHome?: string; claudeConfigDir?: string; paseoCli?: string } = {},
) {
    const container = createContainer();
    container.set(EnvVariables, {
        CODEX_HOME: paths.codexHome ?? codexHome,
        CLAUDE_CONFIG_DIR: paths.claudeConfigDir ?? claudeConfigDir,
        PASEO_CLI: paths.paseoCli ?? paseo,
        ...env,
    });
    return container.resolve(ResolveAgentCommand)();
}

test('a shell no agent runs names no agent', async () => {
    expect(await resolve()).toBeUndefined();
});

test('Codex is named by the last turn of its session file, before Claude Code and Paseo', async () => {
    const agent = await resolve({
        CODEX_THREAD_ID: CODEX_THREAD,
        // Inherited from a Claude Code agent run by Paseo that started this Codex.
        CLAUDE_CODE_SESSION_ID: CLAUDE_SESSION,
        CLAUDECODE: '1',
        PASEO_AGENT_ID: 'claude',
    });

    expect(agent).toEqual({ model: 'gpt-5.6-luna' });
});

test('Claude Code is named by the last answer in its transcript, before Paseo', async () => {
    const agent = await resolve({ CLAUDE_CODE_SESSION_ID: CLAUDE_SESSION, CLAUDECODE: '1', PASEO_AGENT_ID: 'gpt' });

    expect(agent).toEqual({ model: 'claude-opus-5-5' });
});

test('Paseo names the model of any other agent it runs', async () => {
    expect(await resolve({ PASEO_AGENT_ID: 'claude' })).toEqual({ model: 'claude-opus-5-5' });
    expect(await resolve({ PASEO_AGENT_ID: 'gpt' })).toEqual({ model: 'gpt-5.4' });
});

test('an agent whose model cannot be read comes without one, never with another agent’s, and nothing throws', async () => {
    const missing = join(dir, 'missing');
    const cases = [
        // No session file for the thread: Paseo's agent here is the parent, not this Codex.
        resolve({ CODEX_THREAD_ID: 'unknown-thread', PASEO_AGENT_ID: 'claude' }),
        resolve({ CODEX_THREAD_ID: CODEX_THREAD }, { codexHome: missing }),
        resolve({ CLAUDE_CODE_SESSION_ID: 'unknown-session', CLAUDECODE: '1', PASEO_AGENT_ID: 'gpt' }),
        resolve({ CLAUDE_CODE_SESSION_ID: '../../paseo', CLAUDECODE: '1' }),
        resolve({ CLAUDE_CODE_SESSION_ID: CLAUDE_SESSION }, { claudeConfigDir: missing }),
        resolve({ CLAUDECODE: '1' }),
        resolve({ PASEO_AGENT_ID: 'unknown' }),
        resolve({ PASEO_AGENT_ID: 'garbage' }),
        resolve({ PASEO_AGENT_ID: 'nomodel' }),
        resolve({ PASEO_AGENT_ID: 'claude' }, { paseoCli: missing }),
    ];

    for (const agent of await Promise.all(cases)) {
        expect(agent).toEqual({ model: undefined });
    }
});

function turn(model: string): string {
    return jsonLines([{ type: 'turn_context', payload: { model } }]);
}

function jsonLines(entries: unknown[]): string {
    return `${entries.map(entry => JSON.stringify(entry)).join('\n')}\n`;
}
