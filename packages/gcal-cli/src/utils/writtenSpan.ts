import type { TimeInterval } from '../TimeInterval.js';

/**
 * A span as an event's `start` and `end`, shown in the time zone.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function writtenSpan({ start, end }: TimeInterval, timeZone: string) {
    return {
        start: { dateTime: new Date(start).toISOString(), timeZone },
        end: { dateTime: new Date(end).toISOString(), timeZone },
    };
}
