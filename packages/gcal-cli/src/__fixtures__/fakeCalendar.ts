/**
 * A recording fake of the Google Calendar API, behind google-auth's fake Google (its token endpoint and
 * access token check), for running the Calendar commands in-process.
 */
import type { calendar_v3 } from '@googleapis/calendar';

import { startFakeGoogle } from '@nzyme/google-auth/__fixtures__/googleTestCli.js';

import { calendarService } from '../calendarService.js';

/** A calendar the fake holds, by its id. */
export interface FakeCalendar {
    /** Every event, all fields, whatever `fields` a request asks for; an inserted one is added here. */
    events?: calendar_v3.Schema$Event[];
    /** What `freebusy.query` answers; busy periods outside the range are left out. */
    busy?: calendar_v3.Schema$TimePeriod[];
    /** A `freebusy.query` error reason (`notFound`) instead of busy periods. */
    freeBusyError?: string;
    /** The status `events.list` refuses with, as Google does for a calendar shared only as free/busy. */
    eventsStatus?: number;
    /** The message `events.list` refuses with (`Refused` when not given); Google names a rate limit here. */
    eventsMessage?: string;
}

/** Options of {@link startFakeCalendar}. */
export interface FakeCalendarOptions {
    /** The account's address: the id of its primary calendar. */
    email: string;
    /** Calendars by id; `primary` is the account's own. */
    calendars?: Record<string, FakeCalendar>;
}

/** A request the fake received, its path relative to `/calendar/v3`. */
export interface FakeCalendarRequest {
    method: string;
    path: string;
    query: URLSearchParams;
    body?: unknown;
}

const API_PREFIX = '/calendar/v3';
/** Calendars one `freebusy.query` may name; Google errors on the rest. */
const FREEBUSY_LIMIT = 50;
/** An id a client may choose: base32hex, 5 to 1024 characters. */
const CLIENT_EVENT_ID = /^[a-v0-9]{5,1024}$/;

/**
 * Starts the fake. `requests` records every Calendar API call, and `violations` every call no command
 * may make: anything but reading a calendar, listing, reading, inserting, patching and deleting its
 * events and `freeBusy`.
 */
export function startFakeCalendar(options: FakeCalendarOptions) {
    const requests: FakeCalendarRequest[] = [];
    const violations: string[] = [];
    const calendars = options.calendars ?? {};
    const google = startFakeGoogle({ email: options.email, scopes: calendarService.scopes, api: answer });

    return { endpoints: google.endpoints, requests, violations, stop: google.stop };

    async function answer(request: Request) {
        const url = new URL(request.url);
        if (!url.pathname.startsWith(API_PREFIX)) {
            return error(404, 'Not Found');
        }

        const path = url.pathname.slice(API_PREFIX.length);
        const text = await request.text();
        const body: unknown = text ? JSON.parse(text) : undefined;
        requests.push({ method: request.method, path, query: url.searchParams, body });

        const [resource, id, child, ...rest] = path.split('/').filter(Boolean).map(decodeURIComponent);
        const route = `${request.method} ${resource}${child ? `/${child}` : ''}${rest.length ? '/…' : ''}`;
        switch (route) {
            case 'GET calendars':
                return id === 'primary' ? Response.json({ id: options.email }) : error(404, 'Not Found');
            case 'GET calendars/events':
                return listEvents(id, url.searchParams);
            case 'GET calendars/events/…':
                return getEvent(id, rest[0]);
            case 'POST calendars/events':
                return insertEvent(id, url.searchParams, body);
            case 'PATCH calendars/events/…':
                return patchEvent(id, rest[0], url.searchParams, body);
            case 'DELETE calendars/events/…':
                return deleteEvent(id, rest[0]);
            case 'POST freeBusy':
                return queryFreeBusy(body);
            default: {
                const violation = `${request.method} ${path}`;
                violations.push(violation);
                return error(403, violation);
            }
        }
    }

    function listEvents(id: string | undefined, query: URLSearchParams) {
        const calendar = id === undefined ? undefined : calendars[id];
        if (!calendar) {
            return error(404, 'Not Found');
        }

        if (calendar.eventsStatus !== undefined) {
            return error(calendar.eventsStatus, calendar.eventsMessage ?? 'Refused');
        }

        const types = query.getAll('eventTypes');
        const text = query.get('q')?.toLowerCase();
        const items = (calendar.events ?? []).filter(
            event =>
                (!types.length || types.includes(event.eventType ?? 'default')) &&
                (!text || searchedText(event).includes(text)) &&
                overlaps(
                    event.start?.dateTime ?? event.start?.date,
                    event.end?.dateTime ?? event.end?.date,
                    query.get('timeMin') ?? '',
                    query.get('timeMax') ?? '',
                ),
        );
        return Response.json({ items });
    }

    function getEvent(calendarId: string | undefined, eventId: string | undefined) {
        const event = findEvent(calendarId, eventId);
        return event ? Response.json(event) : error(404, 'Not Found');
    }

    /**
     * As Google: an id the client chose must be base32hex and new to the calendar, a deleted event's
     * too (409 `duplicate`); a Meet link is created only with `conferenceDataVersion=1`. The organizer is
     * the calendar the event is created on, `self` on that calendar's copy.
     */
    function insertEvent(calendarId: string | undefined, query: URLSearchParams, body: unknown) {
        if (calendarId === undefined || !isEvent(body)) {
            return error(400, 'Bad Request');
        }

        const id = body.id ?? `generated${requests.length}`;
        if (!CLIENT_EVENT_ID.test(id)) {
            return error(400, 'Invalid resource id value.');
        }

        if (findEvent(calendarId, id)) {
            return Response.json(
                { error: { code: 409, message: 'The requested identifier already exists.', errors: [{ reason: 'duplicate' }] } },
                { status: 409 },
            );
        }

        const meet = query.get('conferenceDataVersion') === '1' && body.conferenceData?.createRequest;
        const event: calendar_v3.Schema$Event = {
            ...body,
            id,
            status: 'confirmed',
            htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
            organizer: { email: calendarId === 'primary' ? options.email : calendarId, self: true },
            hangoutLink: meet ? meetLink(id) : undefined,
        };
        const calendar = (calendars[calendarId] ??= {});
        calendar.events = [...(calendar.events ?? []), event];
        return Response.json(event);
    }

    /**
     * As Google's patch: the fields given replace the stored ones, arrays whole, objects merged into the
     * stored ones with `null` clearing a field. With `conferenceDataVersion=1`, `conferenceData: null`
     * removes the Meet link and a `createRequest` adds one.
     */
    function patchEvent(calendarId: string | undefined, eventId: string | undefined, query: URLSearchParams, body: unknown) {
        const event = findEvent(calendarId, eventId);
        if (!event) {
            return error(404, 'Not Found');
        }

        if (!isEvent(body) || event.status === 'cancelled') {
            return error(400, 'Bad Request');
        }

        const { conferenceData, ...fields } = body;
        for (const [key, value] of Object.entries(fields)) {
            const stored: unknown = Reflect.get(event, key);
            Reflect.set(event, key, isRecord(value) && isRecord(stored) ? merged(stored, value) : value);
        }

        if (query.get('conferenceDataVersion') === '1' && conferenceData !== undefined) {
            event.conferenceData = conferenceData ?? undefined;
            event.hangoutLink = conferenceData?.createRequest ? meetLink(event.id ?? '') : undefined;
        }

        return Response.json(event);
    }

    /** As Google: a deleted event stays, `cancelled`, a series with its occurrences; deleting it again is 410 Gone. */
    function deleteEvent(calendarId: string | undefined, eventId: string | undefined) {
        const event = findEvent(calendarId, eventId);
        if (!event) {
            return error(404, 'Not Found');
        }

        if (event.status === 'cancelled') {
            return error(410, 'Resource has been deleted');
        }

        for (const each of calendars[calendarId ?? '']?.events ?? []) {
            if (each === event || each.recurringEventId === eventId) {
                each.status = 'cancelled';
            }
        }

        return new Response(null, { status: 204 });
    }

    function findEvent(calendarId: string | undefined, eventId: string | undefined) {
        const calendar = calendarId === undefined ? undefined : calendars[calendarId];
        return calendar?.events?.find(event => event.id === eventId);
    }

    function queryFreeBusy(body: unknown) {
        const request = isRecord(body) ? body : {};
        const timeMin = typeof request.timeMin === 'string' ? request.timeMin : '';
        const timeMax = typeof request.timeMax === 'string' ? request.timeMax : '';
        const ids = (Array.isArray(request.items) ? request.items : []).map((item: unknown) =>
            isRecord(item) && typeof item.id === 'string' ? item.id : '',
        );
        const answered: Record<string, calendar_v3.Schema$FreeBusyCalendar> = {};
        for (const [index, id] of ids.entries()) {
            const calendar = calendars[id];
            const reason =
                index >= FREEBUSY_LIMIT
                    ? 'tooManyCalendarsRequested'
                    : (calendar?.freeBusyError ?? (calendar ? undefined : 'notFound'));
            answered[id] = reason
                ? { busy: [], errors: [{ domain: 'calendar', reason }] }
                : { busy: (calendar?.busy ?? []).filter(period => overlaps(period.start, period.end, timeMin, timeMax)) };
        }

        return Response.json({ kind: 'calendar#freeBusy', timeMin, timeMax, calendars: answered });
    }
}

/** `patch` merged into `stored`, a `null` in it removing the field. */
function merged(stored: Record<string, unknown>, patch: Record<string, unknown>) {
    const result = { ...stored, ...patch };
    for (const [key, value] of Object.entries(patch)) {
        if (value === null) {
            delete result[key];
        }
    }

    return result;
}

/** What Google's free-text `q` looks in, lower-case. */
function searchedText(event: calendar_v3.Schema$Event) {
    const attendees = (event.attendees ?? []).map(attendee => attendee.email ?? '');
    return [event.summary, event.description, event.location, ...attendees].join('\n').toLowerCase();
}

function meetLink(id: string) {
    return `https://meet.google.com/${id.slice(0, 3)}-${id.slice(3, 7)}-${id.slice(7, 10)}`;
}

/** Whether a span reaches into `[timeMin, timeMax)`; a date parses as midnight UTC. */
function overlaps(start: string | null | undefined, end: string | null | undefined, timeMin: string, timeMax: string) {
    return Date.parse(start ?? '') < Date.parse(timeMax) && Date.parse(end ?? '') > Date.parse(timeMin);
}

/** An event body: an object whose `id`, when set, is a string. */
function isEvent(value: unknown): value is calendar_v3.Schema$Event {
    return isRecord(value) && (value.id === undefined || typeof value.id === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function error(status: number, message: string) {
    return Response.json({ error: { code: status, message } }, { status });
}
