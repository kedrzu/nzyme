import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { findLastJsonLine } from './findLastJsonLine.js';

/**
 * How every agent signature starts. Readers use it to recognise an agent's text — Slack echoes the
 * emoji back as `:robot_face:`, so a reader of Slack's copy matches the words after it.
 */
export const AGENT_SIGNATURE_PREFIX = '🤖 Written by';

/** How long `paseo inspect` may take before the model is given up on — it must never hold up a write. */
const PASEO_TIMEOUT_MS = 5000;

/** What Claude Code records as the model of a message it made up itself (an API error), not a model's. */
const CLAUDE_SYNTHETIC_MODEL = '<synthetic>';

/** Arguments of {@link readAgentSignature}: what the agent's shell says about the agent running it. */
export interface ReadAgentSignatureParams {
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

/**
 * The line that ends everything an agent writes for a person — `🤖 Written by Claude Opus 5.5`, or
 * `🤖 Written by an AI agent` when the model is unknown — or `undefined` when no agent runs the shell.
 * It names the model, not the person: the text's author is already the person whose sign-in the agent
 * uses.
 *
 * The agent is the first one the shell names: Codex (the last model of its session file), then Claude
 * Code (the last model of its transcript), then Paseo (`paseo inspect`). An agent's own session comes
 * before Paseo because an agent started by a Paseo agent inherits its Paseo id and would be named as
 * its parent. The first agent found decides, so a missing model is never filled in from another agent.
 * Never throws: an unreadable session or a missing, failing or slow Paseo gives the line without a model.
 * @util
 */
export async function readAgentSignature(params: ReadAgentSignatureParams): Promise<string | undefined> {
    if (params.codexThreadId) {
        return formatSignature(await readCodexModel(params.codexHome, params.codexThreadId));
    }
    if (params.claudeSessionId || params.claudeCode) {
        const model = params.claudeSessionId
            ? await readClaudeModel(params.claudeConfigDir, params.claudeSessionId)
            : undefined;
        return formatSignature(model);
    }
    if (params.paseoAgentId) {
        return formatSignature(await readPaseoAgentModel(params.paseoCli, params.paseoAgentId));
    }
    return undefined;
}

function formatSignature(model: string | undefined): string {
    return `${AGENT_SIGNATURE_PREFIX} ${model ? formatModelName(model) : 'an AI agent'}`;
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

/** `claude-opus-5-5` → `Claude Opus 5.5`; any other id (`gpt-5.4`) as given. */
function formatModelName(model: string): string {
    const claude = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model);
    if (!claude) {
        return model;
    }
    const [, family = '', major, minor] = claude;
    return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}.${minor}`;
}
