import type { calendar_v3 } from '@googleapis/calendar';

import { errorStatus } from '@nzyme/utils/errorStatus.js';
import { immutable } from '@nzyme/utils/immutable.js';

import type { CalendarClient } from './createCalendarClient.js';
import type { TimeInterval } from './TimeInterval.js';
import { mergeIntervals } from './utils/mergeIntervals.js';

/** Calendars one `freebusy.query` may name (Google's `calendarExpansionMax`). */
const FREEBUSY_BATCH = 50;

/** Statuses `events.list` refuses an out-of-office read with when the account lacks access to it. */
const REFUSED_STATUSES = immutable([403, 404]);

/** What a calendar's busy times are, or why they could not be read. */
export type CalendarBusyTimes = ReadableCalendarBusyTimes | UnreadableCalendarBusyTimes;

/** A calendar Google answered for. */
export interface ReadableCalendarBusyTimes {
    calendarId: string;
    readable: true;
    /** Busy intervals, sorted and merged. Never what they are: free/busy has no titles. */
    busy: TimeInterval[];
    /** Out-of-office intervals, sorted and merged; Google may count them as busy too. */
    away: TimeInterval[];
    /** The HTTP status that refused the out-of-office read, `away` then being empty. */
    awayRefused?: number;
}

/** A calendar Google reported an error for: it must never be taken as free. */
export interface UnreadableCalendarBusyTimes {
    calendarId: string;
    readable: false;
    /** Google's reasons (`notFound`, …), comma-separated. */
    reason: string;
}

/** Params of {@link readBusyTimes}. */
export interface ReadBusyTimesParams {
    client: CalendarClient;
    calendarIds: readonly string[];
    range: TimeInterval;
    /** The zone an all-day out-of-office event's dates are read in. */
    timeZone: string;
}

/**
 * When each calendar is busy and when its owner is away, in the order given. Reads only free/busy and
 * the start and end of out-of-office events, so nothing of what anyone is doing is ever fetched.
 */
export async function readBusyTimes({
    client,
    calendarIds,
    range,
    timeZone,
}: ReadBusyTimesParams): Promise<CalendarBusyTimes[]> {
    const freeBusy = new Map<string, calendar_v3.Schema$FreeBusyCalendar>();
    for (let index = 0; index < calendarIds.length; index += FREEBUSY_BATCH) {
        const batch = calendarIds.slice(index, index + FREEBUSY_BATCH);
        const response = await client.calendar.freebusy.query(
            {
                requestBody: {
                    timeMin: new Date(range.start).toISOString(),
                    timeMax: new Date(range.end).toISOString(),
                    items: batch.map(id => ({ id })),
                },
            },
            client.call,
        );
        for (const [id, calendar] of Object.entries(response.data.calendars ?? {})) {
            freeBusy.set(id, calendar);
        }
    }

    return Promise.all(calendarIds.map(readCalendar));

    async function readCalendar(calendarId: string): Promise<CalendarBusyTimes> {
        const calendar = freeBusy.get(calendarId);
        if (!calendar) {
            return { calendarId, readable: false, reason: 'missing from the answer' };
        }

        if (calendar.errors?.length) {
            const reason = calendar.errors.map(error => error.reason ?? 'unknown').join(', ');
            return { calendarId, readable: false, reason };
        }

        const busy = mergeIntervals((calendar.busy ?? []).flatMap(period => toInterval(period.start, period.end)));
        try {
            const away = await readOutOfOffice(calendarId);
            return { calendarId, readable: true, busy, away };
        } catch (error) {
            const status = errorStatus(error);
            if (status !== undefined && REFUSED_STATUSES.includes(status) && !isUsageLimit(error)) {
                return { calendarId, readable: true, busy, away: [], awayRefused: status };
            }

            throw error;
        }
    }

    async function readOutOfOffice(calendarId: string) {
        const intervals: TimeInterval[] = [];
        let pageToken: string | undefined;
        do {
            const response = await client.calendar.events.list(
                {
                    calendarId,
                    eventTypes: ['outOfOffice'],
                    singleEvents: true,
                    timeMin: new Date(range.start).toISOString(),
                    timeMax: new Date(range.end).toISOString(),
                    pageToken,
                    // Start and end only: an out-of-office title is its owner's own text.
                    fields: 'nextPageToken, items(start, end)',
                },
                client.call,
            );
            for (const event of response.data.items ?? []) {
                intervals.push(...eventInterval(event, timeZone));
            }

            pageToken = response.data.nextPageToken ?? undefined;
        } while (pageToken);

        return mergeIntervals(intervals);
    }
}

/**
 * Whether the error is Google throttling the account (`Rate Limit Exceeded`, `Calendar usage limits
 * exceeded.`), which it answers with 403 as well as a refusal.
 */
function isUsageLimit(error: unknown): boolean {
    return error instanceof Error && /quota|rate limit|usage limit/i.test(error.message);
}

/** An event's span; an all-day event's dates are read in the time zone. Empty when it has no times. */
function eventInterval(event: calendar_v3.Schema$Event, timeZone: string): TimeInterval[] {
    const { start, end } = event;
    if (start?.dateTime && end?.dateTime) {
        return toInterval(start.dateTime, end.dateTime);
    }

    if (start?.date && end?.date) {
        return [{ start: dateToEpoch(start.date, timeZone), end: dateToEpoch(end.date, timeZone) }];
    }

    return [];
}

/** `YYYY-MM-DD` as the instant that day starts in the time zone. */
function dateToEpoch(date: string, timeZone: string) {
    return Temporal.PlainDate.from(date).toZonedDateTime(timeZone).epochMilliseconds;
}

function toInterval(start: string | null | undefined, end: string | null | undefined): TimeInterval[] {
    return start && end ? [{ start: Date.parse(start), end: Date.parse(end) }] : [];
}
