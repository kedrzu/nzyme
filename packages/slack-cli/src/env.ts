import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** Set by Paseo in the shell of any agent it runs; `paseo inspect` with it names the agent's model. */
export const PASEO_AGENT_ID = defineEnvVariable('PASEO_AGENT_ID', { required: false });

/** The Paseo CLI to ask for the agent's model; Paseo sets it to its own path, `paseo` on PATH otherwise. */
export const PASEO_CLI = defineEnvVariable('PASEO_CLI', { default: 'paseo' });
