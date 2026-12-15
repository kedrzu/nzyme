/** `HH:MM`, `24:00` included. */
const CLOCK_TIME = /^(\d{2}):(\d{2})$/;

/**
 * Minutes since midnight of an `HH:MM` clock time, `24:00` being 1440; `undefined` when it is not one.
 * @util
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
