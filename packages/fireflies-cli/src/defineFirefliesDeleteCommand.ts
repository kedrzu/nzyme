import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { createFirefliesClient } from './createFirefliesClient.js';
import type { FirefliesCommandParams } from './FirefliesCommandsOptions.js';
import type { FirefliesTranscript } from './FirefliesTypes.js';
import { formatMinutes } from './utils/formatMinutes.js';

const DELETE_MUTATION = `
    mutation DeleteTranscript($id: String!) {
        deleteTranscript(id: $id) {
            id
            title
            date
            duration
        }
    }
`;

/**
 * Defines `<prefix> delete <id>`: permanently deletes one meeting — transcript, summary and
 * recording — and prints what was deleted.
 * @__NO_SIDE_EFFECTS__
 */
export function defineFirefliesDeleteCommand(params: FirefliesCommandParams): CommandClass {
    const { prefix } = params;

    return class FirefliesDeleteCommand extends Command {
        static override paths = [[...prefix.split(' '), 'delete']];
        static override usage = Command.Usage({
            category: 'Fireflies',
            description: 'Permanently delete one meeting',
            details: `
                Deletes the meeting from Fireflies for good: its transcript, summary, recording and
                everything else; it cannot be restored. Only a meeting you own can be deleted, and
                Fireflies allows 10 deletions a minute. Prints \`Deleted\` and the meeting's id,
                local date and time, duration in minutes and title, tab-separated.
            `,
            examples: [['One meeting', `${prefix} delete 01JXYZ`]],
        });

        id = Option.String({ name: 'id' });

        override async run() {
            const client = createFirefliesClient({
                apiKey: () => this.container.resolve(params.apiKey),
                endpoint: params.endpoint,
            });
            const deleted = await client<FirefliesTranscript>({
                operation: 'deleteTranscript',
                query: DELETE_MUTATION,
                variables: { id: this.id },
                nullOn: ['object_not_found'],
            });
            if (!deleted) {
                throw new UsageError(`Meeting ${this.id} not found.`);
            }

            const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
            this.context.stdout.write(
                formatTsvLine([
                    'Deleted',
                    deleted.id || this.id,
                    deleted.date == null ? '' : formatLocalDateTime(deleted.date, timeZone),
                    `${formatMinutes(deleted.duration)} min`,
                    deleted.title ?? '',
                ]),
            );
        }
    };
}
