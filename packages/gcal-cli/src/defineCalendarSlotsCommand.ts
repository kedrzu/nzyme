import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { parseCount } from '@nzyme/cli-core/utils/parseCount.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';
import { formatDurationMs } from '@nzyme/utils/formatDurationMs.js';

import type { CalendarPeopleCommandParams } from './CalendarCommandsOptions.js';
import type { CalendarPerson } from './CalendarPeople.js';
import type { CalendarClient } from './createCalendarClient.js';
import { createCalendarClient } from './createCalendarClient.js';
import type { FreeSlotAttendee } from './findFreeSlots.js';
import { findFreeSlots } from './findFreeSlots.js';
import { parseTimeRange } from './parseTimeRange.js';
import type { TimeInterval } from './TimeInterval.js';
import { formatInterval } from './utils/formatInterval.js';
import { mergeIntervals } from './utils/mergeIntervals.js';
import { parseTimeZone } from './utils/parseTimeZone.js';
import type { CalendarBusyTimes } from './readBusyTimes.js';
import { readBusyTimes } from './readBusyTimes.js';
import { parseAttendees } from './utils/parseAttendees.js';
import { parseDurationOption } from './utils/parseDurationOption.js';

/** Days searched when `--to` is not given. */
const DEFAULT_DAYS = 14;

/** A person a slot is searched for, and the calendars that tell when they cannot meet. */
interface SlotAttendee {
    email: string;
    /** Their entry on the people list; unset when they have none. */
    person: CalendarPerson | undefined;
    /** Their work calendar, then their private ones. */
    calendarIds: string[];
}

/**
 * Defines `<prefix> slots [--with <email…>] [--duration] [--from] [--to] [--step] [--limit] [--tz]`: the
 * earliest times the signed-in person and everyone `--with` could meet, inside each one's working hours
 * on their own clock and outside the busy and away times of each one's work and private calendars.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarSlotsCommand(params: CalendarPeopleCommandParams): CommandClass {
    const { prefix } = params;

    return class CalendarSlotsCommand extends Command {
        static override paths = [commandPath(prefix, 'slots')];
        static override usage = Command.Usage({
            category: 'Google Calendar',
            description: 'Find times when people are all free',
            details: `
                Finds the earliest slots of \`--duration\` (default 30m), starting on a \`--step\` grid
                (default 15m), when the signed-in account and every \`--with\` attendee are free: within
                each one's working hours in their current time zone, as the people list holds them, and
                clear of the busy and out-of-office times of their work calendar and the private
                calendars the list names. Searches from \`--from\` (default now) to \`--to\` (default 14
                days later), never before now. Prints each slot in \`--tz\` (default the machine's time
                zone), then each attendee's own time for it. Only times are read, never what anyone is
                doing. A line starting with \`warning:\` names an attendee missing from the people list
                (their work calendar only, at any hour) or a calendar that could not be read (left out):
                tell the person.
            `,
            examples: [
                [
                    'A half hour with two colleagues',
                    `$0 ${commandLine(prefix, 'slots --with ann@example.com --with bob@example.com')}`,
                ],
                [
                    'An hour next week',
                    `$0 ${commandLine(prefix, 'slots --with ann@example.com --duration 1h --from 2026-12-21')}`,
                ],
            ],
        });

        attendees = Option.Array('--with', [], { description: 'An attendee besides you, a work email; repeatable' });
        duration = Option.String('--duration', '30m', { description: 'How long the meeting is: 30m, 1h, 1h30m' });
        from = Option.String('--from', { description: 'Start: a date or a date-time; default now' });
        to = Option.String('--to', { description: 'End: a date (included whole) or a date-time; default 14 days on' });
        step = Option.String('--step', '15m', { description: 'The grid slots start on: 15m, 30m, 1h' });
        limit = Option.String('--limit', '10', { description: 'The most slots to list' });
        timeZone = Option.String('--tz', {
            description: "The time zone to read and print times in; default the machine's",
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            const timeZone = parseTimeZone(this.timeZone);
            const durationMs = parseDurationOption(this.duration, '--duration');
            const stepMs = parseDurationOption(this.step, '--step');
            const limit = parseCount({ value: this.limit, option: '--limit' });
            const now = Date.now();
            const requested = parseTimeRange({
                from: this.from,
                to: this.to,
                timeZone,
                now,
                defaultStart: now,
                defaultDays: DEFAULT_DAYS,
            });
            // Never a slot in the past, and starts on the step grid of the clock.
            const range = { start: roundUp(Math.max(requested.start, now), stepMs, timeZone), end: requested.end };
            if (range.end - range.start < durationMs) {
                throw new UsageError(`No ${this.duration} fits between now and --to.`);
            }

            const client = await createCalendarClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            const people = await this.container.resolve(params.people).list();
            const attendees = [...new Set([client.email.toLowerCase(), ...parseAttendees(this.attendees)])].map(email =>
                toAttendee(email, people),
            );

            const busyTimes = await readAttendeesBusyTimes({ client, attendees, range, timeZone });
            const warnings: string[] = [];
            const constraints = attendees.map(attendee => {
                const zone = attendeeZone(attendee, timeZone);
                const calendars = attendee.calendarIds.map(id => busyTimes.get(calendarKey(zone, id)));
                warnings.push(...attendeeWarnings(attendee, calendars, range));
                return toConstraint(attendee, calendars);
            });
            const slots = findFreeSlots({ attendees: constraints, range, durationMs, stepMs, limit });

            const names = attendees.map(attendee => attendee.email).join(', ');
            const length = formatDurationMs(durationMs);
            this.context.stdout.write(
                `Free ${length} slots ${formatInterval(range, timeZone)} (${timeZone}) for ${names}:\n`,
            );
            if (warnings.length) {
                this.context.stdout.write(`\n${warnings.map(line => `${line}\n`).join('')}`);
            }

            for (const slot of slots) {
                this.context.stdout.write(`\n${formatSlot(slot, attendees, timeZone)}`);
            }

            if (!slots.length) {
                this.context.stdout.write('\nNo free slot in the range.\n');
            }
        }
    };
}

/** Params of {@link readAttendeesBusyTimes}. */
interface ReadAttendeesBusyTimesParams {
    client: CalendarClient;
    attendees: readonly SlotAttendee[];
    range: TimeInterval;
    /** The zone of attendees with no entry. */
    timeZone: string;
}

/**
 * Every attendee's calendars, keyed by {@link calendarKey}: one read per time zone, since an all-day
 * out-of-office event's dates are read on its owner's clock.
 */
async function readAttendeesBusyTimes({ client, attendees, range, timeZone }: ReadAttendeesBusyTimesParams) {
    const idsByZone = new Map<string, Set<string>>();
    for (const attendee of attendees) {
        const zone = attendeeZone(attendee, timeZone);
        const ids = idsByZone.get(zone) ?? new Set();
        for (const id of attendee.calendarIds) {
            ids.add(id);
        }

        idsByZone.set(zone, ids);
    }

    const busyTimes = new Map<string, CalendarBusyTimes>();
    for (const [zone, ids] of idsByZone) {
        const calendars = await readBusyTimes({ client, calendarIds: [...ids], range, timeZone: zone });
        for (const calendar of calendars) {
            busyTimes.set(calendarKey(zone, calendar.calendarId), calendar);
        }
    }

    return busyTimes;
}

/** The zone an attendee's calendars are read in: their own, or `timeZone` when they have no entry. */
function attendeeZone(attendee: SlotAttendee, timeZone: string) {
    return attendee.person?.timeZone ?? timeZone;
}

/** A calendar as read in one zone: the same calendar read in two zones is two entries. */
function calendarKey(zone: string, calendarId: string) {
    return `${zone} ${calendarId}`;
}

function toAttendee(email: string, people: readonly CalendarPerson[]): SlotAttendee {
    const person = people.find(entry => entry.email === email);
    const calendarIds = [email, ...(person?.privateCalendars ?? [])];
    return { email, person, calendarIds: [...new Set(calendarIds)] };
}

/** What the slot search knows of an attendee: every busy and away time it could read, and their hours. */
function toConstraint(attendee: SlotAttendee, calendars: (CalendarBusyTimes | undefined)[]): FreeSlotAttendee {
    const unavailable = calendars.flatMap(calendar => (calendar?.readable ? [...calendar.busy, ...calendar.away] : []));
    return { unavailable, hours: attendee.person };
}

/** Each thing about an attendee the person must hear: a slot found without it may still not suit them. */
function attendeeWarnings(attendee: SlotAttendee, calendars: (CalendarBusyTimes | undefined)[], range: TimeInterval) {
    const { email } = attendee;
    const warnings: string[] = [];
    if (!attendee.person) {
        warnings.push(
            `warning: ${email} is not on the people list: only their work calendar is checked, at any hour of the day.`,
        );
    }

    for (const calendar of calendars) {
        if (!calendar) {
            continue;
        }

        if (!calendar.readable) {
            warnings.push(
                `warning: calendar ${calendar.calendarId} of ${email} is not readable (${calendar.reason}): it is left out.`,
            );
        } else if (calendar.awayRefused !== undefined) {
            warnings.push(
                `warning: out-of-office of calendar ${calendar.calendarId} of ${email} is not readable (HTTP ${calendar.awayRefused}): absences there are not known.`,
            );
        }
    }

    const away = mergeIntervals(calendars.flatMap(calendar => (calendar?.readable ? calendar.away : [])));
    if (away.some(interval => interval.start <= range.start && range.end <= interval.end)) {
        warnings.push(`${email} is away for the whole range.`);
    }

    return warnings;
}

/** A slot in the requested zone, then each attendee's own clock for it. */
function formatSlot(slot: TimeInterval, attendees: readonly SlotAttendee[], timeZone: string) {
    const lines = attendees.map(({ email, person }) =>
        person
            ? `  ${email}: ${formatInterval(slot, person.timeZone)} (${person.timeZone})\n`
            : `  ${email}: time zone unknown\n`,
    );
    return `${formatInterval(slot, timeZone)}\n${lines.join('')}`;
}

/** The first start at or after the instant on the step grid counted from that day's midnight in the zone. */
function roundUp(epochMs: number, stepMs: number, timeZone: string) {
    const midnight = Temporal.Instant.fromEpochMilliseconds(epochMs)
        .toZonedDateTimeISO(timeZone)
        .startOfDay().epochMilliseconds;
    return midnight + Math.ceil((epochMs - midnight) / stepMs) * stepMs;
}
