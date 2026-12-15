import { UsageError } from '@nzyme/cli-core';

import type { TimeInterval } from './intervals.js';
import { canonicalTimeZone } from './utils/canonicalTimeZone.js';

/** Days a range covers when `--to` is not given. */
const DEFAULT_DAYS = 7;

/** `YYYY-MM-DD`, optionally `THH:MM[:SS]` and an offset (`Z`, `+01:00`). */
const CALENDAR_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Params of {@link parseTimeRange}. */
export interface ParseTimeRangeParams {
    /** `--from`; unset starts today at 00:00. */
    from: string | undefined;
    /** `--to`; unset ends `defaultDays` after the start. */
    to: string | undefined;
    /** The zone a date or a date-time without an offset is read in. */
    timeZone: string;
    /** The current instant, for the default start. */
    now: number;
    /** The start when `from` is unset; today at 00:00 by default. */
    defaultStart?: number;
    /** Days the range covers when `to` is unset; {@link DEFAULT_DAYS} by default. */
    defaultDays?: number;
}

/**
 * The range of `--from` and `--to`. Either is a date (`2026-12-15`), read as that day's midnight in
 * the time zone, or a date-time (`2026-12-15T09:30`, with an optional offset). A date as `--to` is
 * included whole: the range ends at the next midnight.
 * @__NO_SIDE_EFFECTS__
 */
export function parseTimeRange(params: ParseTimeRangeParams): TimeInterval {
    const { from, to, timeZone, defaultDays = DEFAULT_DAYS } = params;
    const start = from === undefined ? defaultStartTime(params) : parseCalendarTime(from, '--from', timeZone).start;
    const end = to === undefined ? start.add({ days: defaultDays }) : parseCalendarTime(to, '--to', timeZone).end;
    if (Temporal.ZonedDateTime.compare(end, start) <= 0) {
        throw new UsageError('--to must be after --from.');
    }

    return { start: start.epochMilliseconds, end: end.epochMilliseconds };
}

/**
 * The IANA time zone of `--tz`, in its canonical spelling; the machine's when `--tz` is unset.
 * @__NO_SIDE_EFFECTS__
 */
export function parseTimeZone(value: string | undefined): string {
    const zone = value ?? Temporal.Now.timeZoneId();
    const timeZone = canonicalTimeZone(zone);
    if (timeZone === undefined) {
        throw new UsageError(`--tz must be an IANA time zone such as Europe/Warsaw, got "${zone}".`);
    }

    return timeZone;
}

/**
 * A date-time option (`2026-12-15T09:30`, with an optional offset) as an instant, read in the time zone
 * when it carries no offset. A bare date is refused: it names a day, not a moment.
 * @__NO_SIDE_EFFECTS__
 */
export function parseDateTime(value: string, option: string, timeZone: string): number {
    const time = parseCalendarTime(value, option, timeZone);
    if (time.isDate) {
        throw new UsageError(`${option} must be a date-time (2026-12-15T09:30), got "${value}".`);
    }

    return time.start.epochMilliseconds;
}

/** What {@link parseCalendarTime} read: the span on the zone's clock, and whether the value was a bare date. */
interface CalendarTime {
    start: Temporal.ZonedDateTime;
    end: Temporal.ZonedDateTime;
    isDate: boolean;
}

/** A date as the whole day it names; a date-time as the instant, `start` and `end` alike. */
function parseCalendarTime(value: string, option: string, timeZone: string): CalendarTime {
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

/** `defaultStart` on the zone's clock; today's midnight there when it is unset. */
function defaultStartTime({ now, defaultStart, timeZone }: ParseTimeRangeParams) {
    const time = Temporal.Instant.fromEpochMilliseconds(defaultStart ?? now).toZonedDateTimeISO(timeZone);
    return defaultStart === undefined ? time.startOfDay() : time;
}
