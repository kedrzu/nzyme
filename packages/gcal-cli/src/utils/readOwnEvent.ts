import type { calendar_v3 } from '@googleapis/calendar';

import { UsageError } from '@nzyme/cli-core';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import type { CalendarClient } from '../createCalendarClient.js';

/** Params of {@link readOwnEvent}. */
export interface ReadOwnEventParams {
    client: CalendarClient;
    /** The id `events` or `create` printed: one occurrence of a recurring event, or a single event. */
    id: string;
    /** Act on the whole series the id belongs to (`--series`). */
    series: boolean;
}

/** The event a command changes or deletes. */
export interface OwnEvent {
    /** The event to act on: the series with `series`, otherwise the one the id names. */
    event: calendar_v3.Schema$Event;
    /** The event the id names, an occurrence when it belongs to a series. */
    named: calendar_v3.Schema$Event;
}

/**
 * Reads the event of the account's primary calendar a command is about to change or delete, the whole
 * series with `series`. `null` when that event is deleted already. A `UsageError` when there is no such
 * event, when it is organized by someone else (only the organizer's changes reach the attendees, and a
 * colleague's meeting is not the account's to change), when a series id comes without `series` (it would
 * change every occurrence) and when `series` names an event that does not recur.
 * @util
 */
export async function readOwnEvent({ client, id, series }: ReadOwnEventParams): Promise<OwnEvent | null> {
    const named = await getEvent(client, id);
    if (!named) {
        return null;
    }

    const event = series ? await readSeries(client, named) : named;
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

    return { event, named };
}

/** The series of an occurrence, or the event itself when it is a series; a cancelled occurrence still names its series. */
async function readSeries(client: CalendarClient, named: calendar_v3.Schema$Event) {
    if (named.recurrence?.length) {
        return named;
    }

    if (!named.recurringEventId) {
        throw new UsageError(`--series: event ${named.id} does not recur.`);
    }

    return await getEvent(client, named.recurringEventId);
}

/** The event; `null` when Google says it is gone (410); a `UsageError` when it does not exist. */
async function getEvent(client: CalendarClient, id: string) {
    try {
        const { data } = await client.calendar.events.get({ calendarId: 'primary', eventId: id }, client.call);
        return data;
    } catch (error) {
        switch (errorStatus(error)) {
            case 410:
                return null;
            case 404:
                throw new UsageError(
                    `No event ${id} on the account's calendar. An occurrence id changes when its series is moved or deleted: list the events again.`,
                );
            default:
                throw error;
        }
    }
}
