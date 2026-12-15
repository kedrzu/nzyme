import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import { createCalendarClient } from './createCalendarClient.js';
import { parseTimeRange } from './parseTimeRange.js';
import type { TimeInterval } from './TimeInterval.js';
import { formatInterval } from './utils/formatInterval.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import type { CalendarBusyTimes } from './readBusyTimes.js';
import { readBusyTimes } from './readBusyTimes.js';

/**
 * Defines `<prefix> busy <calendar…> [--from] [--to] [--tz]`: when each calendar is busy and when its
 * owner is away, never what they are doing.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarBusyCommand(params: GoogleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarBusyCommand extends Command {
        static override paths = [commandPath(prefix, 'busy')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Show when calendars are busy',
            details: `
                Asks Google when each calendar is busy, and reads its out-of-office events, from
                \`--from\` (default today 00:00) to \`--to\` (default 7 days later), read and printed in
                \`--tz\` (default the machine's time zone). A calendar is an email address or a calendar
                id; the account needs at least free/busy access to it. Prints each calendar's id, then
                its busy intervals merged and its out-of-office intervals marked \`away\`, or \`free\`.
                Only times are shown, never titles. A calendar Google refuses is printed as
                \`<id>: not readable (<reason>)\` and is not free.
            `,
            examples: [
                ['Two colleagues this week', `$0 ${commandLine(prefix, 'busy ann@example.com bob@example.com')}`],
                [
                    'Tomorrow afternoon',
                    `$0 ${commandLine(prefix, 'busy ann@example.com --from 2026-12-15T12:00 --to 2026-12-15T18:00')}`,
                ],
            ],
        });

        calendarIds = Option.Rest({ required: 1, name: 'calendar' });
        from = Option.String('--from', { description: 'Start: a date or a date-time; default today 00:00' });
        to = Option.String('--to', { description: 'End: a date (included whole) or a date-time; default 7 days on' });
        timeZone = Option.String('--tz', {
            description: "The time zone to read and print times in; default the machine's",
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const range = parseTimeRange({ from: this.from, to: this.to, timeZone, now: Date.now() });
            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });

            const calendars = await readBusyTimes({
                client,
                calendarIds: [...new Set(this.calendarIds)],
                range,
                timeZone,
            });

            this.context.stdout.write(`Busy times ${formatInterval(range, timeZone)} (${timeZone}):\n`);
            for (const calendar of calendars) {
                this.context.stdout.write(`\n${formatBusyTimes(calendar, timeZone)}`);
            }
        }
    };
}

/** One calendar: its id, then one line per interval, `busy` or `away`, by start. */
function formatBusyTimes(calendar: CalendarBusyTimes, timeZone: string) {
    if (!calendar.readable) {
        return `${calendar.calendarId}: not readable (${calendar.reason})\n`;
    }

    const lines = [
        ...calendar.busy.map(interval => ({ interval, label: 'busy' })),
        ...calendar.away.map(interval => ({ interval, label: 'away' })),
    ]
        .toSorted((a, b) => a.interval.start - b.interval.start)
        .map(({ interval, label }) => `  ${formatLine(interval, label)}\n`);
    if (!lines.length) {
        lines.push('  free\n');
    }

    if (calendar.awayRefused !== undefined) {
        lines.push(`  note: out-of-office not readable (HTTP ${calendar.awayRefused})\n`);
    }

    return `${calendar.calendarId}\n${lines.join('')}`;

    function formatLine(interval: TimeInterval, label: string) {
        return `${formatInterval(interval, timeZone)}  ${label}`;
    }
}
