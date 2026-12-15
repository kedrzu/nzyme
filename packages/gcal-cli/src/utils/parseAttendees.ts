import { UsageError } from '@nzyme/cli-core';
import { isEmailValid } from '@nzyme/validation/validators/email.js';

/**
 * The values of an attendee option (`--with`; comma-separated lists allowed) as lower-case addresses,
 * each once and sorted; a `UsageError` naming the option for a value that is not an email address, so no
 * command asks Google about a calendar that cannot be a person's.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseAttendees(values: readonly string[], option = '--with'): string[] {
    const emails = values.flatMap(value => value.split(',')).map(email => email.trim().toLowerCase());
    for (const email of emails) {
        if (!isEmailValid(email)) {
            throw new UsageError(`${option} must be an email address, got "${email}".`);
        }
    }

    return [...new Set(emails)].toSorted();
}
