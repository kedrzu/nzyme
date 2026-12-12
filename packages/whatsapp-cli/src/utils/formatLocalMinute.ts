/**
 * A time as `YYYY-MM-DD HH:MM` in the machine's time zone, so the text sorts by time.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatLocalMinute(date: Date): string {
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;

    function pad(value: number) {
        return String(value).padStart(2, '0');
    }
}
