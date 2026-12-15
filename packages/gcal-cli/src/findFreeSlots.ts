import { assert } from '@nzyme/utils/assert.js';

import type { CalendarPerson, Weekday } from './CalendarPeople.js';
import { clockMinutes } from './CalendarPeople.js';
import type { TimeInterval } from './intervals.js';
import { mergeIntervals } from './intervals.js';

/** `Temporal`'s `dayOfWeek` order: Monday is 1. */
const DAYS_FROM_MONDAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const satisfies readonly Weekday[];

/** One person a slot must suit. */
export interface FreeSlotAttendee {
    /** The busy and away intervals of every calendar of theirs that could be read, in any order. */
    unavailable: readonly TimeInterval[];
    /** Their working hours and the zone they are read in; unset when unknown, then any time counts. */
    hours?: Pick<CalendarPerson, 'workingHours' | 'timeZone'>;
}

/** Params of {@link findFreeSlots}. */
export interface FindFreeSlotsParams {
    attendees: readonly FreeSlotAttendee[];
    /** Where slots may lie; the first candidate starts at `range.start`. */
    range: TimeInterval;
    durationMs: number;
    /** The grid candidates start on, counted from `range.start`. */
    stepMs: number;
    /** Slots returned at most, the earliest ones. */
    limit: number;
}

/**
 * The earliest slots, on the step grid, that lie whole within every attendee's working hours on their
 * own clock and overlap none of their busy or away intervals. Working hours are converted day by day,
 * so a DST change in one attendee's zone moves their hours and no one else's.
 * @__NO_SIDE_EFFECTS__
 */
export function findFreeSlots({ attendees, range, durationMs, stepMs, limit }: FindFreeSlotsParams): TimeInterval[] {
    assert(durationMs > 0 && stepMs > 0, 'The duration and the step must be positive');

    const constraints = attendees.map(attendee => ({
        unavailable: mergeIntervals(attendee.unavailable),
        windows: attendee.hours ? workingWindows(attendee.hours, range) : [range],
    }));

    const slots: TimeInterval[] = [];
    for (let start = range.start; start + durationMs <= range.end && slots.length < limit; start += stepMs) {
        const slot = { start, end: start + durationMs };
        const suitsEveryone = constraints.every(
            ({ unavailable, windows }) =>
                windows.some(window => window.start <= slot.start && slot.end <= window.end) &&
                !unavailable.some(interval => interval.start < slot.end && slot.start < interval.end),
        );
        if (suitsEveryone) {
            slots.push(slot);
        }
    }

    return slots;
}

/** The working hours as instants, every day of the range on the attendee's clock, touching ones joined. */
function workingWindows(hours: Pick<CalendarPerson, 'workingHours' | 'timeZone'>, range: TimeInterval) {
    const { workingHours, timeZone } = hours;
    const first = Temporal.Instant.fromEpochMilliseconds(range.start).toZonedDateTimeISO(timeZone).toPlainDate();
    const windows: TimeInterval[] = [];
    for (let date = first; instantAt(date, 0) < range.end; date = date.add({ days: 1 })) {
        const weekday = DAYS_FROM_MONDAY[date.dayOfWeek - 1];
        assert(weekday, 'dayOfWeek is 1 to 7');
        for (const [start, end] of workingHours[weekday] ?? []) {
            windows.push({ start: instantAt(date, minutesOf(start)), end: instantAt(date, minutesOf(end)) });
        }
    }

    return mergeIntervals(windows);

    // Minutes are added to the clock, so `24:00` is the next midnight and a DST change on that day
    // does not shift the hours; a time the change skips moves forward by the gap.
    function instantAt(date: Temporal.PlainDate, minutes: number) {
        return date.toPlainDateTime().add({ minutes }).toZonedDateTime(timeZone, { disambiguation: 'compatible' })
            .epochMilliseconds;
    }
}

function minutesOf(clock: string) {
    const minutes = clockMinutes(clock);
    assert(minutes !== undefined, `Working hours hold "${clock}", not an HH:MM time`);
    return minutes;
}
