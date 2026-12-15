import type { calendar_v3 } from '@googleapis/calendar';

import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import { createCalendarClient } from './createCalendarClient.js';
import { formatCalendarEvent } from './formatCalendarEvent.js';
import { parseTimeRange } from './parseTimeRange.js';
import { formatInterval } from './utils/formatInterval.js';
import { parseTimeZone } from './utils/parseTimeZone.js';

/** Events listed at most; past this the list says it stopped. */
const MAX_EVENTS = 1000;

/**
 * Defines `<prefix> events [--from] [--to] [--calendar] [--query] [--tz]`: the events of the account's
 * calendar in a range, recurring ones expanded, ordered by start, one block each; with `--query`, only
 * those matching Google's free-text search.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarEventsCommand(params: GoogleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarEventsCommand extends Command {
        static override paths = [commandPath(prefix, 'events')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'List the events in a range',
            details: `
                Lists the events of the account's primary calendar, or of \`--calendar\`, from \`--from\`
                (default today 00:00) to \`--to\` (default 7 days later). Either is a date or a
                date-time read in \`--tz\` (default the machine's time zone) unless it carries an
                offset; a date as \`--to\` is included whole. Recurring events are expanded.
                \`--query\` keeps only events matching Google's free-text search (title, description,
                location, attendees), to check for one before creating it. Prints one
                block per event: when, title, type unless default, the account's response, organizer,
                attendee count, conference link, location and id.
            `,
            examples: [
                ['This week', `$0 ${commandLine(prefix, 'events')}`],
                [
                    'One day, in New York time',
                    `$0 ${commandLine(prefix, 'events --from 2026-12-15 --to 2026-12-15 --tz America/New_York')}`,
                ],
                [
                    'Whether a reminder is there already',
                    `$0 ${commandLine(prefix, 'events --from 2026-12-20 --to 2026-12-20 --query "car inspection"')}`,
                ],
            ],
        });

        from = Option.String('--from', { description: 'Start: a date or a date-time; default today 00:00' });
        to = Option.String('--to', { description: 'End: a date (included whole) or a date-time; default 7 days on' });
        calendarId = Option.String('--calendar', 'primary', { description: 'The calendar id; default primary' });
        query = Option.String('--query', {
            description: "Only events matching this text, Google's free-text search",
        });
        timeZone = Option.String('--tz', {
            description: "The time zone to read and print times in; default the machine's",
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const range = parseTimeRange({ from: this.from, to: this.to, timeZone, now: Date.now() });
            const { calendar, call } = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });

            const events: calendar_v3.Schema$Event[] = [];
            let pageToken: string | undefined;
            do {
                const response = await calendar.events.list(
                    {
                        calendarId: this.calendarId,
                        q: this.query,
                        timeMin: new Date(range.start).toISOString(),
                        timeMax: new Date(range.end).toISOString(),
                        singleEvents: true,
                        orderBy: 'startTime',
                        maxResults: 250,
                        pageToken,
                    },
                    call,
                );
                events.push(...(response.data.items ?? []));
                pageToken = response.data.nextPageToken ?? undefined;
            } while (pageToken && events.length < MAX_EVENTS);

            this.context.stdout.write(`Events ${formatInterval(range, timeZone)} (${timeZone}):\n`);
            for (const event of events) {
                this.context.stdout.write(`\n${formatCalendarEvent(event, timeZone)}`);
            }

            if (!events.length) {
                this.context.stdout.write('\nNo events.\n');
            }

            if (pageToken) {
                this.context.stdout.write(`\nStopped after ${events.length} events.\n`);
            }
        }
    };
}
