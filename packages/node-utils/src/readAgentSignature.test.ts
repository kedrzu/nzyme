import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { readAgentSignature } from './readAgentSignature.js';
import type { ReadAgentSignatureParams } from './readAgentSignature.js';

const CODEX_THREAD = '01a25ae4-f264-7c51-9310-580bcbc82021';
const CLAUDE_SESSION = 'd3915026-eb05-4978-b2dd-403709db1f64';

let dir = '';
let paseo = '';
let codexHome = '';
let claudeConfigDir = '';

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'agent-signature-'));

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

/** A shell no agent runs. */
function personShell(): ReadAgentSignatureParams {
    return {
        codexThreadId: undefined,
        codexHome,
        claudeSessionId: undefined,
        claudeCode: false,
        claudeConfigDir,
        paseoAgentId: undefined,
        paseoCli: paseo,
    };
}

test('a shell no agent runs is not signed', async () => {
    expect(await readAgentSignature(personShell())).toBeUndefined();
});

test('Codex is named by the last turn of its session file, before Claude Code and Paseo', async () => {
    const signature = await readAgentSignature({
        ...personShell(),
        codexThreadId: CODEX_THREAD,
        // Inherited from a Claude Code agent run by Paseo that started this Codex.
        claudeSessionId: CLAUDE_SESSION,
        claudeCode: true,
        paseoAgentId: 'claude',
    });

    expect(signature).toBe('🤖 Written by gpt-5.6-luna');
});

test('Claude Code is named by the last answer in its transcript, by its display name', async () => {
    const signature = await readAgentSignature({
        ...personShell(),
        claudeSessionId: CLAUDE_SESSION,
        claudeCode: true,
        paseoAgentId: 'gpt',
    });

    expect(signature).toBe('🤖 Written by Claude Opus 5.5');
});

test('Paseo names the model of any other agent it runs; other ids are shown as given', async () => {
    expect(await readAgentSignature({ ...personShell(), paseoAgentId: 'claude' })).toBe(
        '🤖 Written by Claude Opus 5.5',
    );
    expect(await readAgentSignature({ ...personShell(), paseoAgentId: 'gpt' })).toBe('🤖 Written by gpt-5.4');
});

test('an agent whose model cannot be read is signed as an AI agent, never as another agent, and nothing throws', async () => {
    const cases: ReadAgentSignatureParams[] = [
        // No session file for the thread: Paseo's agent here is the parent, not this Codex.
        { ...personShell(), codexThreadId: 'unknown-thread', paseoAgentId: 'claude' },
        { ...personShell(), codexThreadId: CODEX_THREAD, codexHome: join(dir, 'missing') },
        { ...personShell(), claudeSessionId: 'unknown-session', claudeCode: true, paseoAgentId: 'gpt' },
        { ...personShell(), claudeSessionId: '../../paseo', claudeCode: true },
        { ...personShell(), claudeSessionId: CLAUDE_SESSION, claudeConfigDir: join(dir, 'missing') },
        { ...personShell(), claudeCode: true },
        { ...personShell(), paseoAgentId: 'unknown' },
        { ...personShell(), paseoAgentId: 'garbage' },
        { ...personShell(), paseoAgentId: 'nomodel' },
        { ...personShell(), paseoAgentId: 'claude', paseoCli: join(dir, 'missing') },
    ];

    for (const params of cases) {
        expect(await readAgentSignature(params)).toBe('🤖 Written by an AI agent');
    }
});

function turn(model: string): string {
    return jsonLines([{ type: 'turn_context', payload: { model } }]);
}

function jsonLines(entries: unknown[]): string {
    return `${entries.map(entry => JSON.stringify(entry)).join('\n')}\n`;
}
