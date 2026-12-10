import { toMinutes } from './toMinutes.js';

/**
 * Formats a Fireflies duration (minutes, a number or a numeric string) to at most one decimal:
 * `45`, `12.5`.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatMinutes(minutes: number | string | null | undefined): string {
    return String(Math.round(toMinutes(minutes) * 10) / 10);
}
