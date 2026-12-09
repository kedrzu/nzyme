import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { findLastJsonLine } from './findLastJsonLine.js';

/** How long `paseo inspect` may take before the model is given up on — it must never hold up a write. */
const PASEO_TIMEOUT_MS = 5000;

/** What Claude Code records as the model of a message it made up itself (an API error), not a model's. */
const CLAUDE_SYNTHETIC_MODEL = '<synthetic>';

/** Arguments of {@link resolveAgent}: what the agent's shell says about the agent running it. */
export interface ResolveAgentParams {
    /** Codex's thread id (`CODEX_THREAD_ID`), set in the shell of a Codex agent. */
    codexThreadId: string | undefined;
    /** Codex's home (`CODEX_HOME`, else `~/.codex`); its session files sit under `sessions/`. */
    codexHome: string;
    /** Claude Code's session id (`CLAUDE_CODE_SESSION_ID`), set in the shell of a Claude Code agent. */
    claudeSessionId: string | undefined;
    /** Whether the shell is a Claude Code agent's (`CLAUDECODE`), with or without a session id. */
    claudeCode: boolean;
    /** Claude Code's config directory (`CLAUDE_CONFIG_DIR`, else `~/.claude`); transcripts sit under `projects/`. */
    claudeConfigDir: string;
    /** The agent's Paseo id (`PASEO_AGENT_ID`), set by Paseo in the shell of any agent it runs. */
    paseoAgentId: string | undefined;
    /** The Paseo executable (`PASEO_CLI` in an agent's shell, else `paseo`). */
    paseoCli: string;
}

/** The AI agent running the shell. */
export interface ResolvedAgent {
    /** Which tool named it. */
    kind: 'codex' | 'claude-code' | 'paseo';
    /** The model id it runs on (`claude-opus-5-5`, `gpt-5.4`); `undefined` when it could not be read. */
    model: string | undefined;
}

/**
 * The AI agent running the shell and its model, or `undefined` when no agent runs it (a person does).
 *
 * The agent is the first one the shell names: Codex (the last model of its session file), then Claude
 * Code (the last model of its transcript), then Paseo (`paseo inspect`). An agent's own session comes
 * before Paseo because an agent started by a Paseo agent inherits its Paseo id and would be named as
 * its parent. The first agent found decides, so a missing model is never filled in from another agent.
 * Session files are read backwards from their end, only as far as the last model. Never throws: an
 * unreadable session or a missing, failing or slow Paseo gives the agent without a model.
 * @util
 */
export async function resolveAgent(params: ResolveAgentParams): Promise<ResolvedAgent | undefined> {
    if (params.codexThreadId) {
        return { kind: 'codex', model: await readCodexModel(params.codexHome, params.codexThreadId) };
    }
    if (params.claudeSessionId || params.claudeCode) {
        const model = params.claudeSessionId
            ? await readClaudeModel(params.claudeConfigDir, params.claudeSessionId)
            : undefined;
        return { kind: 'claude-code', model };
    }
    if (params.paseoAgentId) {
        return { kind: 'paseo', model: await readPaseoAgentModel(params.paseoCli, params.paseoAgentId) };
    }
    return undefined;
}

/** The model of the last turn in the thread's session file, `sessions/<y>/<m>/<d>/rollout-<time>-<id>.jsonl`. */
async function readCodexModel(codexHome: string, threadId: string): Promise<string | undefined> {
    try {
        const file = await findCodexSessionFile(join(codexHome, 'sessions'), threadId);
        return file ? await findLastJsonLine(file, selectCodexModel) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Walks the date folders newest first, so the thread of a running agent — started recently, almost
 * always — is found after a few directory reads rather than a listing of every session ever.
 */
async function findCodexSessionFile(dir: string, threadId: string, depth = 0): Promise<string | undefined> {
    const entries = await readdir(dir, { withFileTypes: true });
    if (depth === 3) {
        const suffix = `-${threadId}.jsonl`;
        const file = entries.find(entry => entry.isFile() && entry.name.endsWith(suffix));
        return file ? join(dir, file.name) : undefined;
    }
    const folders = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    for (const folder of folders.toSorted().toReversed()) {
        const file = await findCodexSessionFile(join(dir, folder), threadId, depth + 1);
        if (file) {
            return file;
        }
    }
    return undefined;
}

/** Codex records the model of every turn in a `turn_context` entry. */
function selectCodexModel(entry: unknown): string | undefined {
    if (readField(entry, 'type') !== 'turn_context') {
        return undefined;
    }
    return readString(readField(entry, 'payload'), 'model');
}

/** The model of the last answer in the session's transcript, `projects/<project>/<session id>.jsonl`. */
async function readClaudeModel(configDir: string, sessionId: string): Promise<string | undefined> {
    try {
        const projects = join(configDir, 'projects');
        const file = `${sessionId}.jsonl`;
        if (file.includes('/') || file.includes('\\')) {
            return undefined;
        }
        const candidates = (await readdir(projects)).map(project => join(projects, project, file));
        const exists = await Promise.all(candidates.map(isFile));
        const transcript = candidates.find((_, index) => exists[index]);
        return transcript ? await findLastJsonLine(transcript, selectClaudeModel) : undefined;
    } catch {
        return undefined;
    }
}

async function isFile(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
}

/**
 * The model of an answer, from its `message.model`. A `"model"` found anywhere else in the line is not
 * this agent's: a tool call starting a subagent carries the subagent's model in its input.
 */
function selectClaudeModel(entry: unknown): string | undefined {
    if (readField(entry, 'type') !== 'assistant') {
        return undefined;
    }
    const model = readString(readField(entry, 'message'), 'model');
    return model === CLAUDE_SYNTHETIC_MODEL ? undefined : model;
}

function readPaseoAgentModel(paseoCli: string, agentId: string): Promise<string | undefined> {
    return new Promise(resolve => {
        try {
            execFile(
                paseoCli,
                ['inspect', agentId, '--json'],
                { timeout: PASEO_TIMEOUT_MS, encoding: 'utf8' },
                (error, stdout) => {
                    resolve(error ? undefined : parsePaseoModel(stdout));
                },
            );
        } catch {
            resolve(undefined);
        }
    });
}

function parsePaseoModel(output: string): string | undefined {
    try {
        return readString(JSON.parse(output), 'Model');
    } catch {
        return undefined;
    }
}

function readField(value: unknown, key: string): unknown {
    return isPlainObject(value) ? value[key] : undefined;
}

/** A non-empty string field of a parsed JSON value. */
function readString(value: unknown, key: string): string | undefined {
    const field = readField(value, key);
    return typeof field === 'string' && field !== '' ? field : undefined;
}
