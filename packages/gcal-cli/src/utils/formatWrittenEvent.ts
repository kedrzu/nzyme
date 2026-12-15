import type { calendar_v3 } from '@googleapis/calendar';

import { formatHeaderBlock } from '@nzyme/cli-core/utils/formatHeaderBlock.js';

import { eventConferenceLink } from './eventConferenceLink.js';
import { formatEventTime } from './formatEventTime.js';

/**
 * An event a command created, changed or deleted, as a `key: value` block: when (a timed event in the
 * time zone, an all-day one as its dates), title, location, attendees other than the account, Meet link
 * (or that it is being created), the event's link and its id.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatWrittenEvent(event: calendar_v3.Schema$Event, timeZone: string): string {
    const attendees = (event.attendees ?? []).filter(attendee => !attendee.self).map(attendee => attendee.email);
    const meetPending = event.conferenceData?.createRequest?.status?.statusCode === 'pending';
    const when = formatEventTime(event, timeZone);

    return formatHeaderBlock([
        // An all-day event's dates are the same in every time zone.
        ['when', event.start?.date ? when : `${when} (${timeZone})`],
        ['title', event.summary ?? ''],
        ['location', event.location ?? ''],
        ['attendees', attendees.join(', ')],
        ['meet', eventConferenceLink(event) || (meetPending ? 'being created, see the event' : '')],
        ['link', event.htmlLink ?? ''],
        ['id', event.id ?? ''],
    ]);
}
