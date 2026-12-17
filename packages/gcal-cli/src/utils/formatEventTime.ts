import type { calendar_v3 } from '@googleapis/calendar';

import { formatInterval } from './formatInterval.js';

/**
 * A timed event as an interval in the time zone; an all-day one as its dates, the last one included.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatEventTime({ start, end }: calendar_v3.Schema$Event, timeZone: string): string {
    if (start?.dateTime && end?.dateTime) {
        return formatInterval({ start: Date.parse(start.dateTime), end: Date.parse(end.dateTime) }, timeZone);
    }

    if (start?.date && end?.date) {
        // Google's end date is exclusive.
        const last = Temporal.PlainDate.from(end.date).subtract({ days: 1 }).toString();
        return last > start.date ? `${start.date} – ${last} (all day)` : `${start.date} (all day)`;
    }

    return '';
}
