import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import type { TimeInterval } from '../TimeInterval.js';

/**
 * An interval in a time zone: `2026-12-15 10:00–11:00` within one day,
 * `2026-12-15 22:00 – 2026-12-16 01:00` across days.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatInterval(interval: TimeInterval, timeZone: string): string {
    const start = formatLocalDateTime(interval.start, timeZone);
    const end = formatLocalDateTime(interval.end, timeZone);
    const [startDate] = start.split(' ');
    const [endDate, endTime] = end.split(' ');

    return startDate === endDate ? `${start}–${endTime}` : `${start} – ${end}`;
}
