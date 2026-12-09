import { execFile } from 'node:child_process';

/**
 * How every agent signature starts. Readers use it to recognise an agent's text — Slack echoes the
 * emoji back as `:robot_face:`, so a reader of Slack's copy matches the words after it.
 */
export const AGENT_SIGNATURE_PREFIX = '🤖 Written by';

/** How long `paseo inspect` may take before the model is given up on — it must never hold up a write. */
const PASEO_TIMEOUT_MS = 5000;

/** Arguments of {@link readAgentSignature}. */
export interface ReadAgentSignatureParams {
    /** The agent's Paseo id (`PASEO_AGENT_ID` in its shell); none outside Paseo. */
    agentId: string | undefined;
    /** The Paseo executable (`PASEO_CLI` in an agent's shell, else `paseo`). */
    paseoCli: string;
}

/**
 * The line that ends everything an agent writes for a person — `🤖 Written by Claude Opus 5.5`, or
 * `🤖 Written by an AI agent` when the model is unknown. It names the model, not the person: the
 * text's author is already the person whose sign-in the agent uses. The model comes from Paseo
 * (`paseo inspect <id> --json`), as Claude Code exposes none to the agent's shell. Never throws: a
 * missing, failing or slow Paseo gives the line without a model.
 * @util
 */
export async function readAgentSignature(params: ReadAgentSignatureParams): Promise<string> {
    const model = params.agentId ? await readPaseoAgentModel(params.paseoCli, params.agentId) : undefined;
    return `${AGENT_SIGNATURE_PREFIX} ${model ? formatModelName(model) : 'an AI agent'}`;
}

function readPaseoAgentModel(paseoCli: string, agentId: string): Promise<string | undefined> {
    return new Promise(resolve => {
        try {
            execFile(
                paseoCli,
                ['inspect', agentId, '--json'],
                { timeout: PASEO_TIMEOUT_MS, encoding: 'utf8' },
                (error, stdout) => {
                    resolve(error ? undefined : parseModel(stdout));
                },
            );
        } catch {
            resolve(undefined);
        }
    });
}

function parseModel(output: string): string | undefined {
    try {
        const parsed: unknown = JSON.parse(output);
        if (parsed == null || typeof parsed !== 'object' || !('Model' in parsed)) {
            return undefined;
        }
        return typeof parsed.Model === 'string' && parsed.Model !== '' ? parsed.Model : undefined;
    } catch {
        return undefined;
    }
}

/** `claude-opus-5-5` → `Claude Opus 5.5`; any other id (`gpt-5.4`) as given. */
function formatModelName(model: string): string {
    const claude = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model);
    if (!claude) {
        return model;
    }
    const [, family = '', major, minor] = claude;
    return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`;
}
