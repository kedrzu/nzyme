import { UsageError } from '@nzyme/cli-core';

import { canonicalTimeZone } from './canonicalTimeZone.js';

/**
 * The IANA time zone of `--tz`, in its canonical spelling; the machine's when `--tz` is unset.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseTimeZone(value: string | undefined): string {
    const zone = value ?? Temporal.Now.timeZoneId();
    const timeZone = canonicalTimeZone(zone);
    if (timeZone === undefined) {
        throw new UsageError(`--tz must be an IANA time zone such as Europe/Warsaw, got "${zone}".`);
    }

    return timeZone;
}
