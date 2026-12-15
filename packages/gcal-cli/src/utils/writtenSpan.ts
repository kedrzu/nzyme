import type { calendar_v3 } from '@googleapis/calendar';

import type { EventSpan } from '../EventSpan.js';
import type { TimeInterval } from '../TimeInterval.js';

/** An event's `start` and `end` as written to Google. */
export interface WrittenSpan {
    start: calendar_v3.Schema$EventDateTime;
    end: calendar_v3.Schema$EventDateTime;
}

/**
 * A span as an event's `start` and `end`: a timed one (or a bare interval) shown in the time zone, an
 * all-day one as dates.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function writtenSpan(span: EventSpan | TimeInterval, timeZone: string): WrittenSpan {
    if ('allDay' in span && span.allDay) {
        return { start: { date: span.start }, end: { date: span.end } };
    }

    return {
        start: { dateTime: new Date(span.start).toISOString(), timeZone },
        end: { dateTime: new Date(span.end).toISOString(), timeZone },
    };
}
