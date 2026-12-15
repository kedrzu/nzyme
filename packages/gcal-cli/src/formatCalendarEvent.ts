import type { calendar_v3 } from '@googleapis/calendar';

import { formatHeaderBlock } from '@nzyme/cli-core/utils/formatHeaderBlock.js';

import { eventConferenceLink } from './utils/eventConferenceLink.js';
import { formatEventTime } from './utils/formatEventTime.js';

/**
 * One event as a `key: value` block: when (in the time zone; an all-day event as its dates), title,
 * type unless `default`, whether it is an occurrence of a recurring event, the account's response,
 * organizer, attendee count, conference link, location and id.
 * @__NO_SIDE_EFFECTS__
 */
export function formatCalendarEvent(event: calendar_v3.Schema$Event, timeZone: string): string {
    const attendees = event.attendees ?? [];
    const type = event.eventType && event.eventType !== 'default' ? event.eventType : '';

    return formatHeaderBlock([
        ['when', formatEventTime(event, timeZone)],
        ['title', event.summary || '(no title)'],
        ['type', type],
        ['recurring', event.recurringEventId ? 'yes' : ''],
        ['response', attendees.find(attendee => attendee.self)?.responseStatus ?? ''],
        ['organizer', event.organizer?.email ?? ''],
        ['attendees', attendees.length ? String(attendees.length) : ''],
        ['conference', eventConferenceLink(event)],
        ['location', event.location ?? ''],
        ['id', event.id ?? ''],
    ]);
}
