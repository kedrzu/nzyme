import { UsageError } from '@nzyme/cli-core';

/** A due date given as `--date`, in the field the API takes it in. */
export type TodoistDueDate =
    | { dueDate: string; dueDatetime?: undefined }
    | { dueDatetime: string; dueDate?: undefined };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * A `--date` value: `YYYY-MM-DD` becomes `dueDate`, an RFC 3339 date-time `dueDatetime`; a `UsageError`
 * for anything else. Natural language (`every monday`) is `--due`, not this.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseTodoistDue(value: string): TodoistDueDate {
    if (DATE.test(value) && isValidDate(value)) {
        return { dueDate: value };
    }

    if (DATE_TIME.test(value) && isValidDate(value)) {
        return { dueDatetime: value };
    }

    throw new UsageError(`--date must be YYYY-MM-DD or an RFC 3339 date-time, got ${value}.`);
}

/**
 * A `--since`/`--until` value as the instant the API filters by, an ISO 8601 UTC date-time. A bare
 * date is midnight UTC; with `endOfDay` it is the next day's midnight, so a bare `--until` includes
 * its whole day against the API's exclusive upper bound. A date-time without an offset is local time.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseTodoistInstant(value: string, option: string, endOfDay = false): string {
    if (DATE.test(value) && isValidDate(value)) {
        const date = new Date(`${value}T00:00:00Z`);
        if (endOfDay) {
            date.setUTCDate(date.getUTCDate() + 1);
        }

        return date.toISOString();
    }

    if (DATE_TIME.test(value) && isValidDate(value)) {
        return new Date(value).toISOString();
    }

    throw new UsageError(`${option} must be YYYY-MM-DD or an RFC 3339 date-time, got ${value}.`);
}

function isValidDate(value: string) {
    const date = new Date(DATE.test(value) ? `${value}T00:00:00Z` : value);
    // `Date` rolls 2026-02-30 over to March; the round trip catches it.
    return !Number.isNaN(date.getTime()) && (!DATE.test(value) || date.toISOString().startsWith(value));
}
