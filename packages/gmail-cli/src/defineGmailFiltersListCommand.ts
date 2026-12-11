import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import { createGmailClient } from './createGmailClient.js';
import type { GmailCommandParams } from './GmailCommandsOptions.js';
import { assertFiltersScope, formatFilter } from './gmailFilters.js';
import { readLabelNames } from './readLabelNames.js';

/**
 * Defines `<prefix> filters list`: one tab-separated line per filter, `id  criteria  action`, labels by
 * name. Registered only when the project enables filters.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailFiltersListCommand(params: GmailCommandParams): CommandClass {
    const { prefix } = params;

    return class GmailFiltersListCommand extends Command {
        static override paths = [commandPath(prefix, 'filters', 'list')];
        static override usage = Command.Usage({
            category: 'Gmail',
            description: 'List the filters of an account',
            details: `
                Prints one tab-separated line per filter: its id, its criteria and its action, labels
                by name. Filters made outside this CLI are listed too, a forward among them.
            `,
        });

        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const client = await createGmailClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            assertFiltersScope(client);

            const [filters, labelNames] = await Promise.all([
                client.gmail.users.settings.filters.list({ userId: 'me' }, client.call),
                readLabelNames(client),
            ]);
            for (const filter of filters.data.filter ?? []) {
                this.context.stdout.write(formatFilter(filter, labelNames));
            }
        }
    };
}
