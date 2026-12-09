import type { CommandClass } from '@nzyme/cli-core/Command.js';
import type { ReadAgentSignatureCommandShape } from '@nzyme/cli-core/ReadAgentSignatureCommand.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { LinearAuthShape } from '../auth/defineLinearAuth.js';
import { defineLinearAuthCommand } from '../auth/defineLinearAuthCommand.js';
import { defineLinearQueryCommand } from './LinearQueryCommand.js';
import { defineLinearSchemaCommand } from './LinearSchemaCommand.js';
import type { LinearCommandsOptions } from './defineLinearCommands.js';

/**
 * Options for the Linear API commands. The credential is either a personal API key (`linear`, the
 * same config and `prefix` as {@link LinearCommandsOptions}) or the person's OAuth sign-in (`auth`,
 * the unit from `defineLinearAuth`, which also adds the `auth` command that signs in).
 */
export type LinearApiCommandsOptions = LinearApiSignatureOptions &
    (
        | Pick<LinearCommandsOptions, 'linear' | 'prefix'>
        | {
              prefix?: string;
              auth: Injectable<LinearAuthShape>;
          }
    );

/** How the Linear API commands sign what an agent writes. */
export interface LinearApiSignatureOptions {
    /**
     * The line `query` appends to the text a mutation writes (`ReadAgentSignatureCommand` signs an
     * agent's writes); `undefined` from it leaves the text alone. Unset, nothing is signed and no lookup
     * runs.
     */
    signature?: Injectable<ReadAgentSignatureCommandShape>;
}

/**
 * Defines the commands that give an agent direct, token-cheap access to the Linear GraphQL API:
 * `query` runs a document, `schema` shows the committed schema one type at a time, and with `auth`
 * (the OAuth sign-in rather than a personal key) `auth` signs the person in. Registered under
 * `prefix`, e.g. `linear query` and `linear schema`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLinearApiCommands(options: LinearApiCommandsOptions): CommandClass[] {
    const commands = [defineLinearQueryCommand(options), defineLinearSchemaCommand(options)];
    if ('auth' in options) {
        commands.push(defineLinearAuthCommand({ prefix: options.prefix, auth: options.auth }));
    }
    return commands;
}
