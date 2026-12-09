import { defineCommand } from '@nzyme/ioc/Command.js';
import { resolveAgent } from '@nzyme/node-utils/resolveAgent.js';
import type { ResolvedAgent } from '@nzyme/node-utils/resolveAgent.js';

import {
    CLAUDE_CODE_SESSION_ID,
    CLAUDE_CONFIG_DIR,
    CLAUDECODE,
    CODEX_HOME,
    CODEX_THREAD_ID,
    PASEO_AGENT_ID,
    PASEO_CLI,
} from './env.js';

/**
 * The AI agent running the CLI and its model, or `undefined` when a person runs it. A product's CLI
 * builds its own signature line from it for the `signature` option of the Slack and Linear commands.
 */
export interface ResolveAgentCommandShape {
    (): Promise<ResolvedAgent | undefined>;
}

/**
 * Names whichever agent runs the CLI — Codex, Claude Code or a Paseo agent — from the environment of
 * its shell (`resolveAgent`).
 */
export const ResolveAgentCommand = defineCommand({
    name: 'ResolveAgentCommand',
    deps: {
        codexThreadId: CODEX_THREAD_ID,
        codexHome: CODEX_HOME,
        claudeSessionId: CLAUDE_CODE_SESSION_ID,
        claudeCode: CLAUDECODE,
        claudeConfigDir: CLAUDE_CONFIG_DIR,
        paseoAgentId: PASEO_AGENT_ID,
        paseoCli: PASEO_CLI,
    },
    setup(deps): ResolveAgentCommandShape {
        return () =>
            resolveAgent({
                codexThreadId: deps.codexThreadId,
                codexHome: deps.codexHome,
                claudeSessionId: deps.claudeSessionId,
                claudeCode: !!deps.claudeCode,
                claudeConfigDir: deps.claudeConfigDir,
                paseoAgentId: deps.paseoAgentId,
                paseoCli: deps.paseoCli,
            });
    },
});
