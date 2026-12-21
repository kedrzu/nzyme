/**
 * The start of the day `YYYY-MM-DD` names in the machine's time zone, or `null` when it names none (2027-02-30).
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseLocalDay(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
        return null;
    }

    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(year, month - 1, day);
    // A day past the month's end rolls over into the next one.
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}
