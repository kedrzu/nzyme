import { randomUUID } from 'node:crypto';

import type { calendar_v3 } from '@googleapis/calendar';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import type { CalendarWriteCommandParams } from './CalendarCommandsOptions.js';
import { createCalendarClient } from './createCalendarClient.js';
import type { EventSpan } from './EventSpan.js';
import type { TimeInterval } from './TimeInterval.js';
import { clockMinutes } from './utils/clockMinutes.js';
import { formatWrittenEvent } from './utils/formatWrittenEvent.js';
import { instantAt } from './utils/instantAt.js';
import { parseAttendees } from './utils/parseAttendees.js';
import { parseCalendarTime } from './utils/parseCalendarTime.js';
import { parseDate } from './utils/parseDate.js';
import { parseDateTime } from './utils/parseDateTime.js';
import { parseDurationOption } from './utils/parseDurationOption.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import { readOwnEvent } from './utils/readOwnEvent.js';
import { recordCalendarWrite } from './utils/recordCalendarWrite.js';
import { resolveCalendarId } from './utils/resolveCalendarId.js';
import type { WrittenSpan } from './utils/writtenSpan.js';
import { writtenSpan } from './utils/writtenSpan.js';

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
 * Defines `<prefix> update <id> [--title] [--description] [--location] [--start] [--end | --duration]
 * [--add-attendee <email…>] [--remove-attendee <email…>] [--meet | --no-meet] [--series] [--no-notify]
 * [--calendar] [--tz]`: changes an event the account's calendar organizes, one occurrence or with
 * `--series` the whole series, Google notifying the attendees unless `--no-notify`. Dates as `--start`
 * and `--end` make or keep it all day. Every change sets a value rather than applying a step, so a run
 * repeated after a timeout changes nothing more.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarUpdateCommand(params: CalendarWriteCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarUpdateCommand extends Command {
        static override paths = [commandPath(prefix, 'update')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Change an event the account organizes',
            details: `
                Changes the event \`<id>\` (as \`events\` or \`create\` print it) on the account's primary
                calendar, or on \`--calendar\`, only if that calendar organizes it. Times are date-times
                read in \`--tz\` (default the machine's time zone) unless they carry an offset;
                \`--start\` alone keeps the length, \`--end\` or \`--duration\` alone keeps the start.
                Dates (2026-12-20) as \`--start\` and \`--end\` make the event all day, or move an
                all-day one, \`--end\` being its last day, included whole: on a timed event \`--start\`
                alone makes it that one day. Turning an all-day event into a timed one takes a
                date-time \`--start\` with \`--end\` or \`--duration\`. \`--location\` sets where it
                takes place, "" clears it. \`--add-attendee\` invites, and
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
                [
                    'Move an all-day event of a secondary calendar to two other days',
                    `$0 ${commandLine(prefix, 'update 1a2b3c --start 2026-12-21 --end 2026-12-22 --calendar abc123@group.calendar.google.com')}`,
                ],
            ],
        });

        id = Option.String({ name: 'id' });
        title = Option.String('--title', { description: 'The new title, seen by every attendee' });
        description = Option.String('--description', { description: 'The new description; "" clears it' });
        location = Option.String('--location', { description: 'Where it takes place, free text; "" clears it' });
        start = Option.String('--start', {
            description:
                "The new start: a date-time, 2026-12-15T10:00, or a date for all day; with --series a time of day in the series' zone",
        });
        end = Option.String('--end', {
            description:
                "The new end: a date-time, or the last day of an all-day event; with --series a time of day in the series' zone; or pass --duration",
        });
        duration = Option.String('--duration', { description: 'The new length: 30m, 1h, 1h30m; or pass --end' });
        addAttendees = Option.Array('--add-attendee', [], { description: 'An email to invite; repeatable' });
        removeAttendees = Option.Array('--remove-attendee', [], { description: 'An email to uninvite; repeatable' });
        meet = Option.Boolean('--meet', { description: 'Add a Google Meet link; --no-meet removes it' });
        series = Option.Boolean('--series', false, { description: 'Change every occurrence of the recurring event' });
        notify = Option.Boolean('--notify', true, {
            description: 'Email the attendees about the change; --no-notify does not',
        });
        calendarId = Option.String('--calendar', 'primary', { description: 'The calendar id; default primary' });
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

            const changes = [title, this.description, this.location, this.meet].some(value => value !== undefined);
            if (!changes && !changesTime && !add.length && !remove.length) {
                throw new UsageError('Nothing to change: pass at least one of the options that change the event.');
            }

            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const event = await readOwnEvent({
                client,
                calendarId: this.calendarId,
                id: this.id,
                series: this.series,
            });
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

            if (this.location !== undefined && this.location !== (event.location ?? '')) {
                patch.location = this.location;
            }

            if (changesTime) {
                const span = this.series ? seriesTime(event, time) : eventTime(event, time, timeZone);
                if (!sameTime(span.start, event.start) || !sameTime(span.end, event.end)) {
                    // Google merges a patched `start` into the stored one: the fields of the other kind
                    // (`date` of an all-day event, `dateTime` of a timed one) must be cleared.
                    patch.start = { date: null, dateTime: null, timeZone: null, ...span.start };
                    patch.end = { date: null, dateTime: null, timeZone: null, ...span.end };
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

            const eventId = event.id ?? this.id;
            const { data } = await client.calendar.events.patch(
                {
                    calendarId: this.calendarId,
                    eventId,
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
            const journal = params.journal && this.container.resolve(params.journal);
            await recordCalendarWrite(journal, {
                at: new Date().toISOString(),
                command: 'update',
                account: client.email.toLowerCase(),
                calendarId: resolveCalendarId(this.calendarId, client.email),
                eventId,
                before: event,
                after: data,
            });
        }
    };
}

/**
 * The new `start` and `end` of a single event or occurrence. Dates as `--start` or `--end` make it all
 * day, date-times timed; with neither (only `--duration`) it stays what it is.
 */
function eventTime(event: calendar_v3.Schema$Event, time: TimeOptions, timeZone: string): WrittenSpan {
    const current = readEventSpan(event);
    const startIsDate =
        time.start === undefined ? undefined : parseCalendarTime(time.start, '--start', timeZone).isDate;
    const endIsDate = time.end === undefined ? undefined : parseCalendarTime(time.end, '--end', timeZone).isDate;
    if (startIsDate !== undefined && endIsDate !== undefined && startIsDate !== endIsDate) {
        throw new UsageError('--start and --end must both be dates (an all-day event) or both date-times.');
    }

    const allDay = startIsDate ?? endIsDate ?? current.allDay;
    return writtenSpan(
        allDay ? newDays(event, current, time, timeZone) : newTimes(event, current, time, timeZone),
        timeZone,
    );
}

/**
 * The days of an all-day event after the time options: `--end` is the last day, included; `--start`
 * alone keeps the number of days of an all-day event and makes a timed one that one day.
 */
function newDays(event: calendar_v3.Schema$Event, current: EventSpan, time: TimeOptions, timeZone: string): EventSpan {
    if (time.duration !== undefined) {
        throw new UsageError('--duration does not apply to an all-day event: pass its last day as --end.');
    }

    let start: Temporal.PlainDate;
    let end: Temporal.PlainDate;
    if (current.allDay) {
        const currentStart = Temporal.PlainDate.from(current.start);
        const currentEnd = Temporal.PlainDate.from(current.end);
        start = time.start === undefined ? currentStart : parseDate(time.start, '--start', timeZone);
        end = time.start === undefined ? currentEnd : start.add(currentStart.until(currentEnd));
    } else {
        if (time.start === undefined) {
            throw new UsageError(`Event ${event.id} has a time: pass --start as a date too to make it all day.`);
        }

        start = parseDate(time.start, '--start', timeZone);
        end = start.add({ days: 1 });
    }

    if (time.end !== undefined) {
        end = parseDate(time.end, '--end', timeZone).add({ days: 1 });
    }

    if (Temporal.PlainDate.compare(end, start) <= 0) {
        throw new UsageError('The event must end after it starts: its last day cannot be before its first.');
    }

    return { allDay: true, start: start.toString(), end: end.toString() };
}

/** The span of a timed event after the time options; an all-day event needs both its new edges. */
function newTimes(event: calendar_v3.Schema$Event, current: EventSpan, time: TimeOptions, timeZone: string): EventSpan {
    if (current.allDay) {
        if (time.start === undefined || (time.end === undefined && time.duration === undefined)) {
            throw new UsageError(
                `Event ${event.id} is all day: pass --start as a date-time with --end or --duration to give it a time.`,
            );
        }
    }

    // An all-day event as the instants its days start at in the time zone; both edges are given anyway.
    const span = current.allDay
        ? { start: dayStart(current.start, timeZone), end: dayStart(current.end, timeZone) }
        : current;
    return { allDay: false, ...newSpan(span, time, (value, option) => parseDateTime(value, option, timeZone)) };
}

function dayStart(date: string, timeZone: string) {
    return Temporal.PlainDate.from(date).toZonedDateTime(timeZone).epochMilliseconds;
}

/**
 * The new `start` and `end` of a series: `--start` and `--end` are times of day on its first occurrence's
 * day in its own time zone, so every occurrence keeps its day and its clock time across daylight saving.
 */
function seriesTime(series: calendar_v3.Schema$Event, time: TimeOptions): WrittenSpan {
    const timeZone = series.start?.timeZone;
    const span = readEventSpan(series);
    if (span.allDay) {
        throw new UsageError(`Series ${series.id} is all day; change its days in Google Calendar.`);
    }

    if (!timeZone) {
        throw new UsageError(`Series ${series.id} has no time zone; change its time in Google Calendar.`);
    }

    const day = Temporal.Instant.fromEpochMilliseconds(span.start).toZonedDateTimeISO(timeZone).toPlainDate();
    const after = newSpan(span, time, (value, option) => {
        const minutes = clockMinutes(value);
        if (minutes === undefined || (option === '--start' && minutes === 24 * 60)) {
            throw new UsageError(
                `With --series, ${option} must be a time of day (15:00) in the series' time zone, got "${value}".`,
            );
        }

        return instantAt(day, minutes, timeZone);
    });

    return writtenSpan({ allDay: false, ...after }, timeZone);
}

/**
 * The span after the time options, each `--start` or `--end` read as an instant by `read`: `--start` alone
 * keeps the length, `--end` or `--duration` alone keeps the start.
 */
function newSpan(span: TimeInterval, time: TimeOptions, read: (value: string, option: string) => number): TimeInterval {
    const start = time.start === undefined ? span.start : read(time.start, '--start');
    let end = start + (span.end - span.start);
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

/** When the event takes place, as Google holds it. */
function readEventSpan(event: calendar_v3.Schema$Event): EventSpan {
    const { start, end } = event;
    if (start?.dateTime && end?.dateTime) {
        return { allDay: false, start: Date.parse(start.dateTime), end: Date.parse(end.dateTime) };
    }

    if (start?.date && end?.date) {
        return { allDay: true, start: start.date, end: end.date };
    }

    throw new UsageError(`Event ${event.id} has no start or end; change its time in Google Calendar.`);
}

/** Whether a new time is the one the event has, so a rerun sends no second notice. */
function sameTime(time: calendar_v3.Schema$EventDateTime, current: calendar_v3.Schema$EventDateTime | undefined) {
    if (time.date || current?.date) {
        return time.date === current?.date;
    }

    return Date.parse(time.dateTime ?? '') === Date.parse(current?.dateTime ?? '');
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
