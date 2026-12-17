import type { TimeInterval } from '../TimeInterval.js';

/**
 * The intervals sorted by start, overlapping and touching ones joined into one.
 * @util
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
