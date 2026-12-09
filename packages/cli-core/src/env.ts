import { homedir } from 'node:os';
import { join } from 'node:path';

import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** Set by Codex in the shell of its agents; names the session file holding the agent's model. */
export const CODEX_THREAD_ID = defineEnvVariable('CODEX_THREAD_ID', { required: false });

/** Codex's home, holding its session files. */
export const CODEX_HOME = defineEnvVariable('CODEX_HOME', { default: () => join(homedir(), '.codex') });

/** Set by Claude Code in the shell of its agents; names the transcript holding the agent's model. */
export const CLAUDE_CODE_SESSION_ID = defineEnvVariable('CLAUDE_CODE_SESSION_ID', { required: false });

/** Set by Claude Code in the shell of its agents. */
export const CLAUDECODE = defineEnvVariable('CLAUDECODE', { required: false });

/** Claude Code's config directory, holding its transcripts. */
export const CLAUDE_CONFIG_DIR = defineEnvVariable('CLAUDE_CONFIG_DIR', { default: () => join(homedir(), '.claude') });

/** Set by Paseo in the shell of any agent it runs; `paseo inspect` with it names the agent's model. */
export const PASEO_AGENT_ID = defineEnvVariable('PASEO_AGENT_ID', { required: false });

/** The Paseo CLI to ask for the agent's model; Paseo sets it to its own path, `paseo` on PATH otherwise. */
export const PASEO_CLI = defineEnvVariable('PASEO_CLI', { default: 'paseo' });
