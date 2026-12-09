import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

/** How long `paseo inspect` may take before the model is given up on — it must never hold up a write. */
const PASEO_TIMEOUT_MS = 5000;

/** Arguments of {@link readPaseoAgentModel}. */
export interface ReadPaseoAgentModelParams {
    /** The Paseo executable. */
    paseoCli: string;
    /** The agent's Paseo id, `PASEO_AGENT_ID` in its shell. */
    agentId: string;
}

/**
 * The model of a Paseo agent (`claude-opus-5-5`), read from `paseo inspect <id> --json`. Claude Code
 * itself exposes no model name to the agent's shell, so Paseo is the one source. Never throws:
 * `undefined` when Paseo is missing, fails, times out or answers without a model.
 * @util
 */
export async function readPaseoAgentModel(params: ReadPaseoAgentModelParams): Promise<string | undefined> {
    try {
        const child = Bun.spawn([params.paseoCli, 'inspect', params.agentId, '--json'], {
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'ignore',
            timeout: PASEO_TIMEOUT_MS,
        });
        const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
        if (exitCode !== 0) {
            return undefined;
        }

        const parsed: unknown = JSON.parse(output);
        return isPlainObject(parsed) && typeof parsed.Model === 'string' && parsed.Model !== ''
            ? parsed.Model
            : undefined;
    } catch {
        return undefined;
    }
}
