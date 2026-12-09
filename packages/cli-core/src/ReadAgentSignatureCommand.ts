import { defineCommand } from '@nzyme/ioc/Command.js';
import { readAgentSignature } from '@nzyme/node-utils/readAgentSignature.js';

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
 * The signature line an agent's writes end with (`🤖 Written by Claude Opus 5.5`), or `undefined` when
 * they are not to be signed. What a product passes to a CLI that writes on a person's behalf (the
 * `signature` option of the Slack and Linear commands); the CLI signs nothing without one.
 */
export interface ReadAgentSignatureCommandShape {
    (): Promise<string | undefined>;
}

/**
 * Signs the writes of whichever agent runs the CLI — Codex, Claude Code or a Paseo agent, named by the
 * environment of its shell (`readAgentSignature`) — and nothing a person runs.
 */
export const ReadAgentSignatureCommand = defineCommand({
    name: 'ReadAgentSignatureCommand',
    deps: {
        codexThreadId: CODEX_THREAD_ID,
        codexHome: CODEX_HOME,
        claudeSessionId: CLAUDE_CODE_SESSION_ID,
        claudeCode: CLAUDECODE,
        claudeConfigDir: CLAUDE_CONFIG_DIR,
        paseoAgentId: PASEO_AGENT_ID,
        paseoCli: PASEO_CLI,
    },
    setup(deps): ReadAgentSignatureCommandShape {
        return () =>
            readAgentSignature({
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
