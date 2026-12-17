import type { calendar_v3 } from '@googleapis/calendar';

/**
 * An event's Meet link, or its conference's video entry point; empty when it has neither.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function eventConferenceLink(event: calendar_v3.Schema$Event): string {
    return (
        event.hangoutLink ??
        event.conferenceData?.entryPoints?.find(entryPoint => entryPoint.entryPointType === 'video')?.uri ??
        ''
    );
}
