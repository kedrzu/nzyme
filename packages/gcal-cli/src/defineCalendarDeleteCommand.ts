import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import { createCalendarClient } from './createCalendarClient.js';
import { formatWrittenEvent } from './utils/formatWrittenEvent.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import { readOwnEvent } from './utils/readOwnEvent.js';

/**
 * Defines `<prefix> delete <id> [--series] [--no-notify] [--tz]`: deletes an event the account organizes,
 * one occurrence or with `--series` the whole series, Google telling the attendees unless `--no-notify`.
 * An event deleted already is reported as such, so a run repeated after a timeout succeeds.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarDeleteCommand(params: GoogleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarDeleteCommand extends Command {
        static override paths = [commandPath(prefix, 'delete')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Delete an event the account organizes',
            details: `
                Deletes the event \`<id>\` (as \`events\` or \`create\` print it) from the account's primary
                calendar, only if the account organizes it. The id of a recurring event's occurrence
                deletes that occurrence only; \`--series\` deletes the whole series instead. Google emails
                the attendees that it is cancelled unless \`--no-notify\`. Run it only after the person has
                agreed. Prints the event deleted, or that it was deleted already.
            `,
            examples: [
                ['Cancel a meeting', `$0 ${commandLine(prefix, 'delete 1a2b3c')}`],
                [
                    'End a weekly meeting, every occurrence',
                    `$0 ${commandLine(prefix, 'delete 1a2b3c_20261215T090000Z --series')}`,
                ],
            ],
        });

        id = Option.String({ name: 'id' });
        series = Option.Boolean('--series', false, { description: 'Delete every occurrence of the recurring event' });
        notify = Option.Boolean('--notify', true, {
            description: 'Email the attendees that it is cancelled; --no-notify does not',
        });
        timeZone = Option.String('--tz', { description: "The time zone to print times in; default the machine's" });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const own = await readOwnEvent({ client, id: this.id, series: this.series });
            if (!own) {
                this.context.stdout.write(`Already deleted: ${this.id}\n`);
                return;
            }

            try {
                await client.calendar.events.delete(
                    {
                        calendarId: 'primary',
                        eventId: own.event.id ?? this.id,
                        sendUpdates: this.notify ? 'all' : 'none',
                    },
                    client.call,
                );
            } catch (error) {
                // Deleted between the read and now: what was asked for is done.
                if (errorStatus(error) !== 410) {
                    throw error;
                }
            }

            this.context.stdout.write('Deleted:\n');
            this.context.stdout.write(formatWrittenEvent(own.event, timeZone));
        }
    };
}
