import { UsageError } from '@nzyme/cli-core';

import { parseCalendarTime } from './parseCalendarTime.js';

/**
 * A date option (`2026-12-20`) as the day it names. A date-time is refused: it names a moment, not a day.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseDate(value: string, option: string, timeZone: string): Temporal.PlainDate {
    const time = parseCalendarTime(value, option, timeZone);
    if (!time.isDate) {
        throw new UsageError(`${option} must be a date (2026-12-20) for an all-day event, got "${value}".`);
    }

    return time.start.toPlainDate();
}
