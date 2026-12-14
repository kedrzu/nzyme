import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

/** A span of time, `end` exclusive, both as epoch milliseconds. */
export interface TimeInterval {
    start: number;
    end: number;
}

/**
 * The intervals sorted by start, overlapping and touching ones joined into one.
 * @__NO_SIDE_EFFECTS__
 */
export function mergeIntervals(intervals: readonly TimeInterval[]): TimeInterval[] {
    const sorted = intervals.toSorted((a, b) => a.start - b.start);
    const merged: TimeInterval[] = [];
    for (const interval of sorted) {
        const last = merged.at(-1);
        if (last && interval.start <= last.end) {
            last.end = Math.max(last.end, interval.end);
        } else {
            merged.push({ ...interval });
        }
    }

    return merged;
}

/**
 * An interval in a time zone: `2026-12-15 10:00–11:00` within one day,
 * `2026-12-15 22:00 – 2026-12-16 01:00` across days.
 * @__NO_SIDE_EFFECTS__
 */
export function formatInterval(interval: TimeInterval, timeZone: string): string {
    const start = formatLocalDateTime(interval.start, timeZone);
    const end = formatLocalDateTime(interval.end, timeZone);
    const [startDate] = start.split(' ');
    const [endDate, endTime] = end.split(' ');

    return startDate === endDate ? `${start}–${endTime}` : `${start} – ${end}`;
}
