import { UsageError } from '@nzyme/cli-core';

/** `YYYY-MM-DD`, optionally `THH:MM[:SS]` and an offset (`Z`, `+01:00`). */
const CALENDAR_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** What {@link parseCalendarTime} read: the span on the zone's clock, and whether the value was a bare date. */
export interface CalendarTime {
    start: Temporal.ZonedDateTime;
    end: Temporal.ZonedDateTime;
    isDate: boolean;
}

/**
 * A date or date-time option on the time zone's clock: a date as the whole day it names, a date-time as
 * the instant, `start` and `end` alike; a `UsageError` naming the option otherwise.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseCalendarTime(value: string, option: string, timeZone: string): CalendarTime {
    const match = CALENDAR_TIME.exec(value.trim());
    if (!match) {
        throw new UsageError(
            `${option} must be a date (2026-12-15) or a date-time (2026-12-15T09:30), got "${value}".`,
        );
    }

    const [, year, month, day, hour, minute, second, offset] = match;
    let start: Temporal.ZonedDateTime;
    try {
        const wall = Temporal.PlainDateTime.from(
            {
                year: Number(year),
                month: Number(month),
                day: Number(day),
                hour: Number(hour ?? 0),
                minute: Number(minute ?? 0),
                second: Number(second ?? 0),
            },
            { overflow: 'reject' },
        );
        // A time a DST change skips moves forward by the gap; one it repeats is its first occurrence.
        start =
            offset === undefined
                ? wall.toZonedDateTime(timeZone, { disambiguation: 'compatible' })
                : Temporal.Instant.from(`${wall.toString()}${offset}`).toZonedDateTimeISO(timeZone);
    } catch (error) {
        if (error instanceof RangeError) {
            throw new UsageError(`${option} is not a real date or time: "${value}".`);
        }

        throw error;
    }

    const isDate = hour === undefined;
    return { start, end: isDate ? start.add({ days: 1 }).startOfDay() : start, isDate };
}
