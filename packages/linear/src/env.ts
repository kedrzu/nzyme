import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** Set by Claude Code in an agent's shell; with `PASEO_AGENT_ID`, tells an agent's `linear query` from a person's. */
export const CLAUDECODE = defineEnvVariable('CLAUDECODE', { required: false });
