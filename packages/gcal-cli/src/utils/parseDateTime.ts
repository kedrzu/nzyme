import { UsageError } from '@nzyme/cli-core';

import { parseCalendarTime } from './parseCalendarTime.js';

/**
 * A date-time option (`2026-12-15T09:30`, with an optional offset) as an instant, read in the time zone
 * when it carries no offset. A bare date is refused: it names a day, not a moment.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseDateTime(value: string, option: string, timeZone: string): number {
    const time = parseCalendarTime(value, option, timeZone);
    if (time.isDate) {
        throw new UsageError(`${option} must be a date-time (2026-12-15T09:30), got "${value}".`);
    }

    return time.start.epochMilliseconds;
}
