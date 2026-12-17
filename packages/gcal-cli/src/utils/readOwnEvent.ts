import type { calendar_v3 } from '@googleapis/calendar';

import { UsageError } from '@nzyme/cli-core';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import type { CalendarClient } from '../createCalendarClient.js';

/** Params of {@link readOwnEvent}. */
export interface ReadOwnEventParams {
    client: CalendarClient;
    /** The calendar holding the event (`--calendar`); default `primary`, the account's own. */
    calendarId?: string;
    /** The id `events` or `create` printed: one occurrence of a recurring event, or a single event. */
    id: string;
    /** Act on the whole series the id belongs to (`--series`). */
    series: boolean;
}

/**
 * Reads the event of the calendar a command is about to change or delete, the whole series with `series`.
 * `null` when that event is deleted already. A `UsageError` when there is no such event, when it is
 * organized by someone else (only the organizer's changes reach the attendees, and a colleague's meeting
 * is not the account's to change), when a series id comes without `series` (it would change every
 * occurrence) and when `series` names an event that does not recur.
 *
 * Google sets `organizer.self` when the organizer is the calendar this copy of the event is on, so an
 * event created on a secondary calendar is that calendar's own, and an invitation copied onto it is not.
 * @util
 */
export async function readOwnEvent({
    client,
    calendarId = 'primary',
    id,
    series,
}: ReadOwnEventParams): Promise<calendar_v3.Schema$Event | null> {
    const named = await getEvent(client, calendarId, id);
    if (!named) {
        return null;
    }

    const event = series ? await readSeries(client, calendarId, named) : named;
    if (!series && named.recurrence?.length) {
        throw new UsageError(
            `Event ${id} is a recurring series: pass --series to act on every occurrence, or the id of one occurrence as listed by events.`,
        );
    }

    if (!event || event.status === 'cancelled') {
        return null;
    }

    if (!event.organizer?.self) {
        throw new UsageError(
            `Event ${id} is organized by ${event.organizer?.email ?? 'someone else'}; only events the account organizes can be changed or deleted.`,
        );
    }

    return event;
}

/** The series of an occurrence, or the event itself when it is a series; a cancelled occurrence still names its series. */
async function readSeries(client: CalendarClient, calendarId: string, named: calendar_v3.Schema$Event) {
    if (named.recurrence?.length) {
        return named;
    }

    if (!named.recurringEventId) {
        throw new UsageError(`--series: event ${named.id} does not recur.`);
    }

    return await getEvent(client, calendarId, named.recurringEventId);
}

/** The event; `null` when Google says it is gone (410); a `UsageError` when it does not exist. */
async function getEvent(client: CalendarClient, calendarId: string, id: string) {
    try {
        const { data } = await client.calendar.events.get({ calendarId, eventId: id }, client.call);
        return data;
    } catch (error) {
        switch (errorStatus(error)) {
            case 410:
                return null;
            case 404:
                throw new UsageError(
                    `No event ${id} on calendar ${calendarId}. An occurrence id changes when its series is moved or deleted: list the events again.`,
                );
            default:
                throw error;
        }
    }
}
