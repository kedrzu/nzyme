import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { readAgentSignature } from './readAgentSignature.js';

let dir = '';
let paseo = '';

beforeAll(async () => {
    // A stand-in for the Paseo CLI: `inspect <id> --json` answers per agent id, like the real one.
    dir = await mkdtemp(join(tmpdir(), 'agent-signature-'));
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
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

test('a Claude model id is shown by its display name', async () => {
    expect(await readAgentSignature({ agentId: 'claude', paseoCli: paseo })).toBe('🤖 Written by Claude Opus 5.5');
});

test('any other model id is shown as given', async () => {
    expect(await readAgentSignature({ agentId: 'gpt', paseoCli: paseo })).toBe('🤖 Written by gpt-5.4');
});

test('without a model, for whatever reason, the line names an AI agent and nothing throws', async () => {
    const cases = [
        { agentId: undefined, paseoCli: paseo },
        { agentId: 'unknown', paseoCli: paseo },
        { agentId: 'garbage', paseoCli: paseo },
        { agentId: 'nomodel', paseoCli: paseo },
        { agentId: 'claude', paseoCli: join(dir, 'missing') },
    ];

    for (const params of cases) {
        expect(await readAgentSignature(params)).toBe('🤖 Written by an AI agent');
    }
});
