/**
 * Reads a Fireflies duration — minutes, sent as a number or a numeric string — as a number; 0 when
 * missing or not numeric.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function toMinutes(minutes: number | string | null | undefined): number {
    const value = Number(minutes ?? 0);
    return Number.isFinite(value) ? value : 0;
}
