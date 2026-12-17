import { UsageError } from '@nzyme/cli-core';

import type { TimeInterval } from './TimeInterval.js';
import { parseCalendarTime } from './utils/parseCalendarTime.js';

/** Days a range covers when `--to` is not given. */
const DEFAULT_DAYS = 7;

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

/** `defaultStart` on the zone's clock; today's midnight there when it is unset. */
function defaultStartTime({ now, defaultStart, timeZone }: ParseTimeRangeParams) {
    const time = Temporal.Instant.fromEpochMilliseconds(defaultStart ?? now).toZonedDateTimeISO(timeZone);
    return defaultStart === undefined ? time.startOfDay() : time;
}
