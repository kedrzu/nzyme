import { UsageError } from '@nzyme/cli-core';

/** `1h30m`, `45m`, `2h`. */
const DURATION = /^(?:(\d+)h)?(?:(\d+)m)?$/;

/**
 * A length such as `1h30m`, `45m` or `2h` in milliseconds; a `UsageError` naming the option otherwise.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseDurationOption(value: string, option: string): number {
    const match = DURATION.exec(value.trim());
    const minutes = match ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) : 0;
    if (!minutes) {
        throw new UsageError(`${option} must be a length such as 30m, 1h or 1h30m, got "${value}".`);
    }

    return minutes * 60_000;
}
