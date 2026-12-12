import type { CommandClass } from '@nzyme/cli-core/Command.js';

import { defineFirefliesClient } from './defineFirefliesClient.js';
import { defineFirefliesDeleteCommand } from './defineFirefliesDeleteCommand.js';
import { defineFirefliesMeetingsCommand } from './defineFirefliesMeetingsCommand.js';
import { defineFirefliesTranscriptCommand } from './defineFirefliesTranscriptCommand.js';
import type { FirefliesCommandParams, FirefliesCommandsOptions } from './FirefliesCommandsOptions.js';

/**
 * Defines the Fireflies commands: `meetings`, `transcript` and `delete`. Spread them into a product
 * CLI's `execute({ commands })`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineFirefliesCommands(options: FirefliesCommandsOptions): CommandClass[] {
    const params: FirefliesCommandParams = {
        prefix: options.prefix ?? 'fireflies',
        client: defineFirefliesClient({ apiKey: options.apiKey, endpoint: options.endpoint }),
    };

    return [
        defineFirefliesMeetingsCommand(params),
        defineFirefliesTranscriptCommand(params),
        defineFirefliesDeleteCommand(params),
    ];
}
