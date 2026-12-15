import { immutable } from '@nzyme/utils/immutable.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';
import { isEmailValid } from '@nzyme/validation/validators/email.js';

import { canonicalTimeZone } from './utils/canonicalTimeZone.js';

/** The days of the week, as the keys of {@link WorkingHours}. */
export const WEEKDAYS = immutable(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const);

/** A day of the week. */
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * A person's working hours on the clock of wherever they are, per weekday: `HH:MM` pairs, start
 * before end, `24:00` ending at midnight. A day left out is not worked.
 */
export type WorkingHours = Partial<Record<Weekday, [string, string][]>>;

/** What the Calendar commands know of a person, kept by the product. */
export interface CalendarPerson {
    /** The work account, lower-case: the id of their work calendar. */
    email: string;
    /** Ids of private calendars they shared as free/busy, which count as much as the work one. */
    privateCalendars: string[];
    workingHours: WorkingHours;
    /** Their current IANA time zone, the one {@link workingHours} are read in. */
    timeZone: string;
}

/**
 * The product's list of people, an injectable service passed as the `people` option. The commands read
 * it, and `timezone` writes the signed-in person's own time zone back.
 */
export interface CalendarPeople {
    list(): Promise<CalendarPerson[]>;
    /** Changes only the time zone of the person with the work account `email`. */
    setTimeZone(email: string, timeZone: string): Promise<void>;
}

/** `HH:MM`, `24:00` included. */
const CLOCK_TIME = /^(\d{2}):(\d{2})$/;

/**
 * A person as the product stores them (parsed JSON), checked field by field. Throws an error naming
 * `source` (a file, a record) and the bad field; the email comes back lower-case and the time zone in
 * its canonical spelling. Fields it does not know are left out.
 * @__NO_SIDE_EFFECTS__
 */
export function parseCalendarPerson(value: unknown, source: string): CalendarPerson {
    if (!isPlainObject(value)) {
        throw invalid('must be an object');
    }

    return {
        email: parseEmail(value.email),
        privateCalendars: parsePrivateCalendars(value.privateCalendars),
        workingHours: parseWorkingHours(value.workingHours),
        timeZone: parseTimeZone(value.timeZone),
    };

    function parseEmail(email: unknown) {
        if (typeof email !== 'string' || !isEmailValid(email.trim())) {
            throw invalid('email must be an email address');
        }

        return email.trim().toLowerCase();
    }

    function parsePrivateCalendars(calendars: unknown) {
        if (!Array.isArray(calendars)) {
            throw invalid('privateCalendars must be a list of calendar ids, empty when there are none');
        }

        return calendars.map((calendar: unknown, index) => {
            if (typeof calendar !== 'string' || !calendar.trim()) {
                throw invalid(`privateCalendars[${index}] must be a calendar id`);
            }

            return calendar.trim();
        });
    }

    function parseWorkingHours(hours: unknown) {
        if (!isPlainObject(hours)) {
            throw invalid('workingHours must be an object keyed by weekday (mon … sun)');
        }

        const parsed: WorkingHours = {};
        for (const [day, spans] of Object.entries(hours)) {
            if (!isWeekday(day)) {
                throw invalid(`workingHours.${day} is not a weekday; use mon, tue, wed, thu, fri, sat or sun`);
            }

            if (!Array.isArray(spans)) {
                throw invalid(`workingHours.${day} must be a list of ["HH:MM", "HH:MM"] pairs`);
            }

            parsed[day] = spans.map((span: unknown, index) => parseSpan(span, `workingHours.${day}[${index}]`));
        }

        return parsed;
    }

    function parseSpan(span: unknown, field: string): [string, string] {
        if (!Array.isArray(span) || span.length !== 2) {
            throw invalid(`${field} must be a ["HH:MM", "HH:MM"] pair`);
        }

        const pair: unknown[] = span;
        const [start, end] = pair;
        if (typeof start !== 'string' || typeof end !== 'string') {
            throw invalid(`${field} must be a ["HH:MM", "HH:MM"] pair`);
        }

        const startMinutes = clockMinutes(start);
        const endMinutes = clockMinutes(end);
        if (startMinutes === undefined || endMinutes === undefined || startMinutes >= endMinutes) {
            throw invalid(`${field} must be a ["HH:MM", "HH:MM"] pair, start before end, at most "24:00"`);
        }

        return [start, end];
    }

    function parseTimeZone(timeZone: unknown) {
        const canonical = typeof timeZone === 'string' && timeZone ? canonicalTimeZone(timeZone) : undefined;
        if (canonical !== undefined) {
            return canonical;
        }

        throw invalid('timeZone must be an IANA time zone such as Europe/Warsaw');
    }

    function invalid(message: string) {
        return new Error(`Invalid calendar person in ${source}: ${message}.`);
    }
}

/**
 * Minutes since midnight of an `HH:MM` clock time, `24:00` being 1440; `undefined` when it is not one.
 * @__NO_SIDE_EFFECTS__
 */
export function clockMinutes(value: string): number | undefined {
    const match = CLOCK_TIME.exec(value);
    if (!match) {
        return undefined;
    }

    const minutes = Number(match[1]) * 60 + Number(match[2]);
    return Number(match[2]) < 60 && minutes <= 24 * 60 ? minutes : undefined;
}

function isWeekday(value: string): value is Weekday {
    return WEEKDAYS.some(day => day === value);
}
