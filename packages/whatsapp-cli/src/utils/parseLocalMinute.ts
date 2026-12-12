/**
 * Parses `YYYY-MM-DD` or `YYYY-MM-DD HH:MM` as a time in the machine's time zone; `null` when the text is neither,
 * or names a day or time that does not exist on the calendar (`2026-02-30`, `24:00`). A wall-clock time the clock
 * skips at a daylight-saving change (`02:30` on a spring-forward night) is the moment just after the jump.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseLocalMinute(text: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(text);
    if (!match) {
        return null;
    }

    const [year, month, day, hour, minute] = match.slice(1).map(part => Number(part ?? 0));
    if (year == null || month == null || day == null || hour == null || minute == null) {
        return null;
    }

    // Checked on the UTC calendar, which has no daylight-saving gaps, so a skipped local time is not rejected.
    const calendar = new Date(Date.UTC(year, month - 1, day));
    const exists = calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day && hour < 24 && minute < 60;
    return exists ? new Date(year, month - 1, day, hour, minute) : null;
}
