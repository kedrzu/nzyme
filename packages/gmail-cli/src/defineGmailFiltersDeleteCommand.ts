import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import { createGmailClient } from './createGmailClient.js';
import type { GmailCommandParams } from './GmailCommandsOptions.js';
import { assertFiltersScope, formatFilter } from './gmailFilters.js';
import { readLabelNames } from './readLabelNames.js';

/**
 * Defines `<prefix> filters delete <id>`: deletes a filter and prints what it did, so it can be made
 * again. Messages it already labelled keep their labels. Registered only when the project enables filters.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailFiltersDeleteCommand(params: GmailCommandParams): CommandClass {
    const { prefix } = params;

    return class GmailFiltersDeleteCommand extends Command {
        static override paths = [commandPath(prefix, 'filters', 'delete')];
        static override usage = Command.Usage({
            category: 'Gmail',
            description: 'Delete a filter',
            details: `
                Takes the id \`${commandLine(prefix, 'filters list')}\` prints, and prints the deleted
                filter's line. Mail the filter already labelled keeps its labels.
            `,
        });

        id = Option.String({ name: 'id' });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const client = await createGmailClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            assertFiltersScope(client);
            const { gmail, call } = client;

            const [filter, labelNames] = await Promise.all([
                gmail.users.settings.filters.get({ userId: 'me', id: this.id }, call),
                readLabelNames(client),
            ]);
            await gmail.users.settings.filters.delete({ userId: 'me', id: this.id }, call);

            this.context.stdout.write(`Filter deleted: ${formatFilter(filter.data, labelNames)}`);
        }
    };
}
