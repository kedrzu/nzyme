import { createHash } from 'node:crypto';

import type { calendar_v3 } from '@googleapis/calendar';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatHeaderBlock } from '@nzyme/cli-core/utils/formatHeaderBlock.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import type { CalendarClient } from './createCalendarClient.js';
import { createCalendarClient } from './createCalendarClient.js';
import type { TimeInterval } from './intervals.js';
import { formatInterval } from './intervals.js';
import { parseDateTime, parseTimeZone } from './parseTimeRange.js';
import { eventConferenceLink } from './utils/eventConferenceLink.js';
import { parseDurationOption } from './utils/parseDurationOption.js';

/** What makes two `create` runs the same event, and so its id. */
interface EventIdentity {
    account: string;
    title: string;
    time: TimeInterval;
    /** Lower-case, without duplicates or the account. */
    attendees: string[];
}

/**
 * Defines `<prefix> create --title --start (--duration | --end) [--with <email…>] [--meet] [--description]
 * [--tz]`: an event on the account's primary calendar, every attendee invited by Google. Its id is
 * derived from the account, title, time and attendees, so a run repeated after a timeout finds the event
 * the first one created instead of creating, and inviting to, a second.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarCreateCommand(params: GoogleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarCreateCommand extends Command {
        static override paths = [commandPath(prefix, 'create')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Create an event and invite its attendees',
            details: `
                Creates an event on the account's primary calendar from \`--start\` for \`--duration\`
                or until \`--end\` (one of them), both date-times read in \`--tz\` (default the
                machine's time zone) unless they carry an offset. Google emails an invitation to every
                \`--with\` attendee, and to nobody else. \`--meet\` adds a Google Meet link. Run it only
                after the person has agreed to this exact event: the invitations go out at once.
                Running it again with the same title, time and attendees creates nothing and prints the
                event the first run created. Prints when (in \`--tz\`), title, attendees, Meet link,
                the event's link and its id.
            `,
            examples: [
                [
                    'Half an hour with a colleague, on Meet',
                    `$0 ${commandLine(prefix, 'create --title "Weekly sync" --start 2026-12-15T10:00 --duration 30m --with ann@example.com --meet')}`,
                ],
            ],
        });

        title = Option.String('--title', { required: true, description: 'The event title, seen by every attendee' });
        start = Option.String('--start', { required: true, description: 'Start: a date-time, 2026-12-15T10:00' });
        duration = Option.String('--duration', { description: 'How long: 30m, 1h, 1h30m; or pass --end' });
        end = Option.String('--end', { description: 'End: a date-time; or pass --duration' });
        attendees = Option.Array('--with', [], { description: 'An attendee to invite, an email; repeatable' });
        meet = Option.Boolean('--meet', false, { description: 'Add a Google Meet link' });
        description = Option.String('--description', { description: 'The event description' });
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

            const time = this.parseTime(timeZone);
            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const identity: EventIdentity = {
                account: client.email.toLowerCase(),
                title,
                time,
                attendees: parseAttendees(this.attendees, client.email),
            };

            const id = eventId(identity);
            const created = await insertEvent({
                client,
                event: toEvent({ id, identity, timeZone, description: this.description, meet: this.meet }),
            });
            const event = created ?? (await readExistingEvent(client, id));

            this.context.stdout.write(created ? 'Created:\n' : 'Already exists, created by an earlier run:\n');
            this.context.stdout.write(formatCreatedEvent(event, timeZone));
        }

        /** `--start` and `--duration` or `--end` as the event's span. */
        private parseTime(timeZone: string): TimeInterval {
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

            return { start, end };
        }
    };
}

/** `--with` values, comma-separated lists allowed, as lower-case addresses: each once, never the account. */
function parseAttendees(values: readonly string[], account: string) {
    const emails = values.flatMap(value => value.split(',')).map(email => email.trim().toLowerCase());
    for (const email of emails) {
        if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
            throw new UsageError(`--with must be an email address, got "${email}".`);
        }
    }

    return [...new Set(emails)].filter(email => email !== account.toLowerCase()).toSorted();
}

/**
 * The event's id: a SHA-256 of its identity in hex, which is valid base32hex as Google requires of an id
 * a client chooses (lower-case a–v and digits, 5 to 1024 characters).
 */
function eventId({ account, title, time, attendees }: EventIdentity) {
    const identity = JSON.stringify([account, title, time.start, time.end, attendees]);
    return createHash('sha256').update(identity).digest('hex');
}

/** Params of {@link toEvent}. */
interface ToEventParams {
    id: string;
    identity: EventIdentity;
    timeZone: string;
    description: string | undefined;
    meet: boolean;
}

function toEvent({ id, identity, timeZone, description, meet }: ToEventParams): calendar_v3.Schema$Event {
    return {
        id,
        summary: identity.title,
        description,
        start: { dateTime: new Date(identity.time.start).toISOString(), timeZone },
        end: { dateTime: new Date(identity.time.end).toISOString(), timeZone },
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
    event: calendar_v3.Schema$Event;
}

/** The created event, or `null` when an event with its id exists already (Google's 409 `duplicate`). */
async function insertEvent({ client, event }: InsertEventParams) {
    try {
        const response = await client.calendar.events.insert(
            {
                calendarId: 'primary',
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

async function readExistingEvent(client: CalendarClient, id: string) {
    const { data } = await client.calendar.events.get({ calendarId: 'primary', eventId: id }, client.call);
    if (data.status === 'cancelled') {
        // Google keeps a deleted event's id, so the same details can never be created again.
        throw new UsageError(
            `This event was created before and then deleted (id ${id}); change the title or the time to create it again.`,
        );
    }

    return data;
}

function formatCreatedEvent(event: calendar_v3.Schema$Event, timeZone: string) {
    const start = Date.parse(event.start?.dateTime ?? '');
    const end = Date.parse(event.end?.dateTime ?? '');
    const attendees = (event.attendees ?? []).filter(attendee => !attendee.self).map(attendee => attendee.email);
    const meetPending = event.conferenceData?.createRequest?.status?.statusCode === 'pending';

    return formatHeaderBlock([
        ['when', `${formatInterval({ start, end }, timeZone)} (${timeZone})`],
        ['title', event.summary ?? ''],
        ['attendees', attendees.join(', ')],
        ['meet', eventConferenceLink(event) || (meetPending ? 'being created, see the event' : '')],
        ['link', event.htmlLink ?? ''],
        ['id', event.id ?? ''],
    ]);
}
