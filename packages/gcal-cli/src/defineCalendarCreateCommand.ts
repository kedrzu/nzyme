import { createHash } from 'node:crypto';

import type { calendar_v3 } from '@googleapis/calendar';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import type { CalendarWriteCommandParams } from './CalendarCommandsOptions.js';
import type { CalendarClient } from './createCalendarClient.js';
import { createCalendarClient } from './createCalendarClient.js';
import type { EventSpan } from './EventSpan.js';
import { formatWrittenEvent } from './utils/formatWrittenEvent.js';
import { parseAttendees } from './utils/parseAttendees.js';
import { parseCalendarTime } from './utils/parseCalendarTime.js';
import { parseDate } from './utils/parseDate.js';
import { parseDateTime } from './utils/parseDateTime.js';
import { parseDurationOption } from './utils/parseDurationOption.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import { recordCalendarWrite } from './utils/recordCalendarWrite.js';
import { resolveCalendarId } from './utils/resolveCalendarId.js';
import { writtenSpan } from './utils/writtenSpan.js';

/** What makes two `create` runs the same event, and so its id. */
interface EventIdentity {
    account: string;
    /** The calendar's real id: the account's address for its primary calendar. */
    calendarId: string;
    title: string;
    time: EventSpan;
    /** Lower-case, without duplicates or the account. */
    attendees: string[];
}

/**
 * Defines `<prefix> create --title --start [--duration | --end] [--with <email…>] [--meet] [--description]
 * [--location] [--calendar] [--tz]`: an event on the account's primary calendar or on `--calendar`, every
 * attendee invited by Google. A date as `--start` makes an all-day event. Its id is derived from the
 * account, calendar, title, time and attendees, so a run repeated after a timeout finds the event the
 * first one created instead of creating, and inviting to, a second.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarCreateCommand(params: CalendarWriteCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarCreateCommand extends Command {
        static override paths = [commandPath(prefix, 'create')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Create an event and invite its attendees',
            details: `
                Creates an event on the account's primary calendar, or on \`--calendar\` (a calendar id
                the account can write to). A date-time as \`--start\` makes a timed event lasting
                \`--duration\` or until \`--end\` (one of them), both read in \`--tz\` (default the
                machine's time zone) unless they carry an offset. A date as \`--start\` (2026-12-20)
                makes an all-day event; \`--end\` is then its last day, included whole (default: the
                start day only), and \`--duration\` is refused. Google emails an invitation to every
                \`--with\` attendee, and to nobody else. \`--meet\` adds a Google Meet link. Run it only
                after the person has agreed to this exact event: the invitations go out at once.
                Running it again with the same calendar, title, time and attendees creates nothing and
                prints the event the first run created. Prints when (in \`--tz\`), title, location,
                attendees, Meet link, the event's link and its id.
            `,
            examples: [
                [
                    'Half an hour with a colleague, on Meet',
                    `$0 ${commandLine(prefix, 'create --title "Weekly sync" --start 2026-12-15T10:00 --duration 30m --with ann@example.com --meet')}`,
                ],
                [
                    'An all-day reminder on a secondary calendar',
                    `$0 ${commandLine(prefix, 'create --title "Car inspection" --start 2026-12-20 --calendar abc123@group.calendar.google.com')}`,
                ],
            ],
        });

        title = Option.String('--title', { required: true, description: 'The event title, seen by every attendee' });
        start = Option.String('--start', {
            required: true,
            description: 'Start: a date-time, 2026-12-15T10:00; a date, 2026-12-20, for an all-day event',
        });
        duration = Option.String('--duration', { description: 'How long: 30m, 1h, 1h30m; or pass --end' });
        end = Option.String('--end', {
            description: 'End: a date-time, or pass --duration; for an all-day event its last day, a date',
        });
        attendees = Option.Array('--with', [], { description: 'An attendee to invite, an email; repeatable' });
        meet = Option.Boolean('--meet', false, { description: 'Add a Google Meet link' });
        description = Option.String('--description', { description: 'The event description' });
        location = Option.String('--location', { description: 'Where it takes place, free text' });
        calendarId = Option.String('--calendar', 'primary', { description: 'The calendar id; default primary' });
        timeZone = Option.String('--tz', {
            description: "The time zone to read and print times in; default the machine's",
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const title = this.title.trim();
            if (!title) {
                throw new UsageError('--title must not be empty.');
            }

            const time = this.parseSpan(timeZone);
            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const account = client.email.toLowerCase();
            const identity: EventIdentity = {
                account,
                calendarId: resolveCalendarId(this.calendarId, account),
                title,
                time,
                attendees: parseAttendees(this.attendees).filter(email => email !== account),
            };

            const id = eventId(identity);
            const created = await insertEvent({
                client,
                calendarId: this.calendarId,
                event: toEvent({
                    id,
                    identity,
                    timeZone,
                    description: this.description,
                    location: this.location,
                    meet: this.meet,
                }),
            });
            const event = created ?? (await readExistingEvent(client, this.calendarId, id));

            this.context.stdout.write(created ? 'Created:\n' : 'Already exists, created by an earlier run:\n');
            this.context.stdout.write(formatWrittenEvent(event, timeZone));
            if (created) {
                const journal = params.journal && this.container.resolve(params.journal);
                await recordCalendarWrite(journal, {
                    at: new Date().toISOString(),
                    command: 'create',
                    account,
                    calendarId: identity.calendarId,
                    eventId: created.id ?? id,
                    before: null,
                    after: created,
                });
            }
        }

        /** `--start` and `--duration` or `--end` as the event's span, all day when `--start` is a date. */
        private parseSpan(timeZone: string): EventSpan {
            if (parseCalendarTime(this.start, '--start', timeZone).isDate) {
                return this.parseDays(timeZone);
            }

            const start = parseDateTime(this.start, '--start', timeZone);
            if ((this.duration === undefined) === (this.end === undefined)) {
                throw new UsageError('Pass either --duration or --end.');
            }

            const end =
                this.end === undefined
                    ? start + parseDurationOption(this.duration ?? '', '--duration')
                    : parseDateTime(this.end, '--end', timeZone);
            if (end <= start) {
                throw new UsageError('--end must be after --start.');
            }

            return { allDay: false, start, end };
        }

        /** An all-day event from the `--start` date to the `--end` date, both included. */
        private parseDays(timeZone: string): EventSpan {
            if (this.duration !== undefined) {
                throw new UsageError(
                    '--duration does not apply to an all-day event (--start is a date): pass its last day as --end, or nothing for one day.',
                );
            }

            const first = parseDate(this.start, '--start', timeZone);
            const last = this.end === undefined ? first : parseDate(this.end, '--end', timeZone);
            if (Temporal.PlainDate.compare(last, first) < 0) {
                throw new UsageError('--end must not be before --start.');
            }

            return { allDay: true, start: first.toString(), end: last.add({ days: 1 }).toString() };
        }
    };
}

/**
 * The event's id: a SHA-256 of its identity in hex, which is valid base32hex as Google requires of an id
 * a client chooses (lower-case a–v and digits, 5 to 1024 characters). Ids are unique per calendar; the
 * calendar enters the hash only when it is not the account's primary one, so a primary event keeps the
 * id earlier versions gave it and a rerun across an upgrade still finds it.
 */
function eventId({ account, calendarId, title, time, attendees }: EventIdentity) {
    const identity: unknown[] = [account, title, time.start, time.end, attendees];
    if (calendarId !== account) {
        identity.push(calendarId);
    }

    return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

/** Params of {@link toEvent}. */
interface ToEventParams {
    id: string;
    identity: EventIdentity;
    timeZone: string;
    description: string | undefined;
    location: string | undefined;
    meet: boolean;
}

function toEvent({ id, identity, timeZone, description, location, meet }: ToEventParams): calendar_v3.Schema$Event {
    return {
        id,
        summary: identity.title,
        description,
        location,
        ...writtenSpan(identity.time, timeZone),
        attendees: identity.attendees.map(email => ({ email })),
        // The event id as the request id: Google ignores a repeated one rather than adding a second conference.
        conferenceData: meet
            ? { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } }
            : undefined,
    };
}

/** Params of {@link insertEvent}. */
interface InsertEventParams {
    client: CalendarClient;
    calendarId: string;
    event: calendar_v3.Schema$Event;
}

/** The created event, or `null` when an event with its id exists already (Google's 409 `duplicate`). */
async function insertEvent({ client, calendarId, event }: InsertEventParams) {
    try {
        const response = await client.calendar.events.insert(
            {
                calendarId,
                // The person agreed to invite them; `none` would also leave external calendars without it.
                sendUpdates: 'all',
                conferenceDataVersion: 1,
                requestBody: event,
            },
            client.call,
        );
        return response.data;
    } catch (error) {
        if (errorStatus(error) === 409) {
            return null;
        }

        throw error;
    }
}

async function readExistingEvent(client: CalendarClient, calendarId: string, id: string) {
    const { data } = await client.calendar.events.get({ calendarId, eventId: id }, client.call);
    if (data.status === 'cancelled') {
        // Google keeps a deleted event's id, so the same details can never be created again.
        throw new UsageError(
            `This event was created before and then deleted (id ${id}); change the title or the time to create it again.`,
        );
    }

    return data;
}
