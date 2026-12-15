import { UsageError } from '@nzyme/cli-core';

import type { TimeInterval } from './intervals.js';
import { canonicalTimeZone } from './utils/canonicalTimeZone.js';
import { machineTimeZone } from './utils/machineTimeZone.js';
import { startOfDay } from './utils/startOfDay.js';
import type { WallTime } from './utils/wallTimeAt.js';
import { wallTimeAt } from './utils/wallTimeAt.js';
import { zonedTimeToEpoch } from './utils/zonedTimeToEpoch.js';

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
    const { from, to, timeZone, now, defaultStart = startOfDay(now, timeZone), defaultDays = DEFAULT_DAYS } = params;
    const start = from === undefined ? defaultStart : parseCalendarTime(from, '--from', timeZone).start;
    const end = to === undefined ? addDays(start, defaultDays, timeZone) : parseCalendarTime(to, '--to', timeZone).end;
    if (end <= start) {
        throw new UsageError('--to must be after --from.');
    }

    return { start, end };
}

/**
 * The IANA time zone of `--tz`, in its canonical spelling; the machine's when `--tz` is unset.
 * @__NO_SIDE_EFFECTS__
 */
export function parseTimeZone(value: string | undefined): string {
    const zone = value ?? machineTimeZone();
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

    return time.start;
}

/** What {@link parseCalendarTime} read: the span, and whether the value was a bare date. */
interface CalendarTime extends TimeInterval {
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
    const wall: WallTime = {
        year: Number(year),
        month: Number(month),
        day: Number(day),
        hour: Number(hour ?? 0),
        minute: Number(minute ?? 0),
        second: Number(second ?? 0),
    };
    if (!isValidWallTime(wall)) {
        throw new UsageError(`${option} is not a real date or time: "${value}".`);
    }

    if (hour === undefined) {
        const start = zonedTimeToEpoch(wall, timeZone);
        return { start, end: addDays(start, 1, timeZone), isDate: true };
    }

    const instant =
        offset === undefined
            ? zonedTimeToEpoch(wall, timeZone)
            : Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - offsetMs(offset);
    return { start: instant, end: instant, isDate: false };
}

/** Whole days later on the zone's clock, so a DST change does not shift the time of day. */
function addDays(epochMs: number, days: number, timeZone: string) {
    const wall = wallTimeAt(epochMs, timeZone);
    return zonedTimeToEpoch({ ...wall, day: wall.day + days }, timeZone);
}

/** Rejects `2026-02-30` and `25:00`, which `Date.UTC` would roll over. */
function isValidWallTime(wall: WallTime) {
    const date = new Date(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second));
    return (
        date.getUTCFullYear() === wall.year &&
        date.getUTCMonth() === wall.month - 1 &&
        date.getUTCDate() === wall.day &&
        date.getUTCHours() === wall.hour &&
        date.getUTCMinutes() === wall.minute &&
        date.getUTCSeconds() === wall.second
    );
}

/** `Z`, `+01:00` or `-0500` in milliseconds east of UTC. */
function offsetMs(offset: string) {
    if (offset === 'Z') {
        return 0;
    }

    const sign = offset.startsWith('-') ? -1 : 1;
    const digits = offset.slice(1).replace(':', '');
    return sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) * 60_000;
}
