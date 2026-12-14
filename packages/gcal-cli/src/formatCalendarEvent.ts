import type { calendar_v3 } from '@googleapis/calendar';

import { formatHeaderBlock } from '@nzyme/cli-core/utils/formatHeaderBlock.js';

import { formatInterval } from './intervals.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One event as a `key: value` block: when (in the time zone; an all-day event as its dates), title,
 * type unless `default`, the account's response, organizer, attendee count, conference link,
 * location and id.
 * @__NO_SIDE_EFFECTS__
 */
export function formatCalendarEvent(event: calendar_v3.Schema$Event, timeZone: string): string {
    const attendees = event.attendees ?? [];
    const type = event.eventType && event.eventType !== 'default' ? event.eventType : '';

    return formatHeaderBlock([
        ['when', formatEventTime(event, timeZone)],
        ['title', event.summary || '(no title)'],
        ['type', type],
        ['response', attendees.find(attendee => attendee.self)?.responseStatus ?? ''],
        ['organizer', event.organizer?.email ?? ''],
        ['attendees', attendees.length ? String(attendees.length) : ''],
        ['conference', conferenceLink(event)],
        ['location', event.location ?? ''],
        ['id', event.id ?? ''],
    ]);
}

/** A timed event as an interval in the time zone; an all-day one as its dates, the last one included. */
function formatEventTime({ start, end }: calendar_v3.Schema$Event, timeZone: string) {
    if (start?.dateTime && end?.dateTime) {
        return formatInterval({ start: Date.parse(start.dateTime), end: Date.parse(end.dateTime) }, timeZone);
    }

    if (start?.date && end?.date) {
        // Google's end date is exclusive.
        const last = new Date(Date.parse(end.date) - DAY_MS).toISOString().slice(0, 10);
        return last > start.date ? `${start.date} – ${last} (all day)` : `${start.date} (all day)`;
    }

    return '';
}

/** The Meet link, or the conference's video entry point. */
function conferenceLink(event: calendar_v3.Schema$Event) {
    return (
        event.hangoutLink ??
        event.conferenceData?.entryPoints?.find(entryPoint => entryPoint.entryPointType === 'video')?.uri ??
        ''
    );
}
