import { randomUUID } from 'node:crypto';

import type { calendar_v3 } from '@googleapis/calendar';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import { createCalendarClient } from './createCalendarClient.js';
import type { TimeInterval } from './TimeInterval.js';
import { clockMinutes } from './utils/clockMinutes.js';
import { formatWrittenEvent } from './utils/formatWrittenEvent.js';
import { parseAttendees } from './utils/parseAttendees.js';
import { parseDateTime } from './utils/parseDateTime.js';
import { parseDurationOption } from './utils/parseDurationOption.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import { readOwnEvent } from './utils/readOwnEvent.js';

/**
 * A patch body. `conferenceData: null` is how the API removes a Meet link (with `conferenceDataVersion=1`),
 * a value the SDK's `Schema$Event` type leaves out.
 */
interface EventPatch extends Omit<calendar_v3.Schema$Event, 'conferenceData'> {
    conferenceData?: calendar_v3.Schema$ConferenceData | null;
}

/** The time options as given; each `undefined` when not passed. */
interface TimeOptions {
    start: string | undefined;
    end: string | undefined;
    duration: string | undefined;
}

/**
 * Defines `<prefix> update <id> [--title] [--description] [--start] [--end | --duration]
 * [--add-attendee <email…>] [--remove-attendee <email…>] [--meet | --no-meet] [--series] [--no-notify]
 * [--tz]`: changes an event the account organizes, one occurrence or with `--series` the whole series,
 * Google notifying the attendees unless `--no-notify`. Every change sets a value rather than applying a
 * step, so a run repeated after a timeout changes nothing more.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarUpdateCommand(params: GoogleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarUpdateCommand extends Command {
        static override paths = [commandPath(prefix, 'update')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Change an event the account organizes',
            details: `
                Changes the event \`<id>\` (as \`events\` or \`create\` print it) on the account's primary
                calendar, only if the account organizes it. Times are date-times read in \`--tz\` (default
                the machine's time zone) unless they carry an offset; \`--start\` alone keeps the length,
                \`--end\` or \`--duration\` alone keeps the start. \`--add-attendee\` invites, and
                \`--remove-attendee\` uninvites, an email (repeatable); the others keep their answers.
                \`--meet\` adds a Google Meet link, \`--no-meet\` removes it. The id of a recurring event's
                occurrence changes that occurrence only; \`--series\` changes the whole series instead, and
                with it \`--start\` and \`--end\` are times of day (15:00) read in the series' own time zone,
                not \`--tz\`, which every occurrence takes on its own day. Google
                emails the attendees about the change unless \`--no-notify\`. Run it only after the person
                has agreed to this exact change. Prints the event as changed.
            `,
            examples: [
                [
                    'Move a meeting by an hour and invite one more person',
                    `$0 ${commandLine(prefix, 'update 1a2b3c --start 2026-12-15T11:00 --add-attendee bob@example.com')}`,
                ],
                [
                    'Rename a weekly meeting, every occurrence',
                    `$0 ${commandLine(prefix, 'update 1a2b3c_20261215T090000Z --series --title "Team sync"')}`,
                ],
                [
                    "Move a weekly meeting to 15:00 in the series' time zone, every occurrence",
                    `$0 ${commandLine(prefix, 'update 1a2b3c_20261215T090000Z --series --start 15:00')}`,
                ],
            ],
        });

        id = Option.String({ name: 'id' });
        title = Option.String('--title', { description: 'The new title, seen by every attendee' });
        description = Option.String('--description', { description: 'The new description; "" clears it' });
        start = Option.String('--start', {
            description:
                "The new start: a date-time, 2026-12-15T10:00; with --series a time of day in the series' zone",
        });
        end = Option.String('--end', {
            description:
                "The new end: a date-time, with --series a time of day in the series' zone; or pass --duration",
        });
        duration = Option.String('--duration', { description: 'The new length: 30m, 1h, 1h30m; or pass --end' });
        addAttendees = Option.Array('--add-attendee', [], { description: 'An email to invite; repeatable' });
        removeAttendees = Option.Array('--remove-attendee', [], { description: 'An email to uninvite; repeatable' });
        meet = Option.Boolean('--meet', { description: 'Add a Google Meet link; --no-meet removes it' });
        series = Option.Boolean('--series', false, { description: 'Change every occurrence of the recurring event' });
        notify = Option.Boolean('--notify', true, {
            description: 'Email the attendees about the change; --no-notify does not',
        });
        timeZone = Option.String('--tz', {
            description: "The time zone to read and print times in; default the machine's",
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const time: TimeOptions = { start: this.start, end: this.end, duration: this.duration };
            const changesTime = time.start !== undefined || time.end !== undefined || time.duration !== undefined;
            const add = parseAttendees(this.addAttendees, '--add-attendee');
            const remove = parseAttendees(this.removeAttendees, '--remove-attendee');
            const title = this.title?.trim();
            if (title === '') {
                throw new UsageError('--title must not be empty.');
            }

            if (time.end !== undefined && time.duration !== undefined) {
                throw new UsageError('Pass either --end or --duration, not both.');
            }

            if (add.some(email => remove.includes(email))) {
                throw new UsageError('An address cannot be both added and removed.');
            }

            const changes = [title, this.description, this.meet].some(value => value !== undefined);
            if (!changes && !changesTime && !add.length && !remove.length) {
                throw new UsageError('Nothing to change: pass at least one of the options that change the event.');
            }

            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const event = await readOwnEvent({ client, id: this.id, series: this.series });
            if (!event) {
                throw new UsageError(`Event ${this.id} has been deleted.`);
            }

            const patch: EventPatch = {};
            if (title !== undefined && title !== event.summary) {
                patch.summary = title;
            }

            if (this.description !== undefined && this.description !== (event.description ?? '')) {
                patch.description = this.description;
            }

            if (changesTime) {
                const span = this.series ? seriesTime(event, time) : eventTime(event, time, timeZone);
                if (!sameInstant(span.start, event.start) || !sameInstant(span.end, event.end)) {
                    Object.assign(patch, span);
                }
            }

            const attendees = changedAttendees({ event, add, remove, account: client.email.toLowerCase() });
            if (attendees) {
                patch.attendees = attendees;
            }

            if (this.meet === true && !event.conferenceData) {
                patch.conferenceData = {
                    createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
                };
            }

            if (this.meet === false && event.conferenceData) {
                patch.conferenceData = null;
            }

            if (!Object.keys(patch).length) {
                this.context.stdout.write('Already as asked, nothing changed:\n');
                this.context.stdout.write(formatWrittenEvent(event, timeZone));
                return;
            }

            const { data } = await client.calendar.events.patch(
                {
                    calendarId: 'primary',
                    eventId: event.id ?? this.id,
                    sendUpdates: this.notify ? 'all' : 'none',
                    // Without it Google ignores `conferenceData`, adding or removing a Meet link.
                    conferenceDataVersion: 1,
                    // The SDK types the body as an event, whose `conferenceData` cannot be the documented `null`.
                    requestBody: patch as calendar_v3.Schema$Event,
                },
                client.call,
            );

            this.context.stdout.write('Updated:\n');
            this.context.stdout.write(formatWrittenEvent(data, timeZone));
        }
    };
}

/** The new `start` and `end` of a single event or occurrence, in the time zone. */
function eventTime(event: calendar_v3.Schema$Event, time: TimeOptions, timeZone: string) {
    const span = newSpan(currentSpan(event), time, (value, option) => parseDateTime(value, option, timeZone));
    return writtenSpan(span, timeZone);
}

/**
 * The new `start` and `end` of a series: `--start` and `--end` are times of day on its first occurrence's
 * day in its own time zone, so every occurrence keeps its day and its clock time across daylight saving.
 */
function seriesTime(series: calendar_v3.Schema$Event, time: TimeOptions) {
    const timeZone = series.start?.timeZone;
    if (!timeZone) {
        throw new UsageError(`Series ${series.id} has no time zone; change its time in Google Calendar.`);
    }

    const span = currentSpan(series);
    const day = Temporal.Instant.fromEpochMilliseconds(span.start).toZonedDateTimeISO(timeZone).toPlainDate();
    const after = newSpan(span, time, (value, option) => {
        const minutes = clockMinutes(value);
        if (minutes === undefined || (option === '--start' && minutes === 24 * 60)) {
            throw new UsageError(
                `With --series, ${option} must be a time of day (15:00) in the series' time zone, got "${value}".`,
            );
        }

        return day.toPlainDateTime().add({ minutes }).toZonedDateTime(timeZone).epochMilliseconds;
    });

    return writtenSpan(after, timeZone);
}

/** A span as the event's `start` and `end`, in the time zone. */
function writtenSpan({ start, end }: TimeInterval, timeZone: string) {
    return {
        start: { dateTime: new Date(start).toISOString(), timeZone },
        end: { dateTime: new Date(end).toISOString(), timeZone },
    };
}

/**
 * The span after the time options, each `--start` or `--end` read as an instant by `read`: `--start` alone
 * keeps the length, `--end` or `--duration` alone keeps the start.
 */
function newSpan(span: TimeInterval, time: TimeOptions, read: (value: string, option: string) => number): TimeInterval {
    const start = time.start === undefined ? span.start : read(time.start, '--start');
    let end = start + spanLength(span);
    if (time.end !== undefined) {
        end = read(time.end, '--end');
    } else if (time.duration !== undefined) {
        end = start + parseDurationOption(time.duration, '--duration');
    }

    if (end <= start) {
        throw new UsageError('The event must end after it starts.');
    }

    return { start, end };
}

function currentSpan(event: calendar_v3.Schema$Event): TimeInterval {
    const start = event.start?.dateTime;
    const end = event.end?.dateTime;
    if (!start || !end) {
        throw new UsageError(`Event ${event.id} is all day; its time cannot be changed here.`);
    }

    return { start: Date.parse(start), end: Date.parse(end) };
}

/** Whether a new time is the one the event has, so a rerun sends no second notice. */
function sameInstant(time: calendar_v3.Schema$EventDateTime, current: calendar_v3.Schema$EventDateTime | undefined) {
    return Date.parse(time.dateTime ?? '') === Date.parse(current?.dateTime ?? '');
}

function spanLength({ start, end }: TimeInterval) {
    return end - start;
}

/** Params of {@link changedAttendees}. */
interface ChangedAttendeesParams {
    event: calendar_v3.Schema$Event;
    add: string[];
    remove: string[];
    /** The account's address, lower-case: never added to its own event. */
    account: string;
}

/**
 * The attendee list with `add` invited and `remove` uninvited, everyone else kept with their answer;
 * `undefined` when that changes nothing, so adding someone invited already is no error.
 */
function changedAttendees({ event, add, remove, account }: ChangedAttendeesParams) {
    const current = event.attendees ?? [];
    const present = new Set(current.map(attendee => attendee.email?.toLowerCase()));
    const kept = current.filter(attendee => !remove.includes(attendee.email?.toLowerCase() ?? ''));
    const added = add.filter(email => email !== account && !present.has(email)).map(email => ({ email }));
    if (kept.length === current.length && !added.length) {
        return undefined;
    }

    return [...kept, ...added];
}
