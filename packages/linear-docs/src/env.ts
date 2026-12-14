import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** Set by Claude Code for hooks: the project's root, preferred over the hook input's `cwd`, which follows the agent. */
export const CLAUDE_PROJECT_DIR = defineEnvVariable('CLAUDE_PROJECT_DIR', { default: () => '' });
