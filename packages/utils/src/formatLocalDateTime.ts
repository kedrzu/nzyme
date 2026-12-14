/**
 * Formats an instant as `YYYY-MM-DD HH:MM` (24-hour) in an IANA time zone, so the text sorts by time.
 * The time zone defaults to the machine's.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatLocalDateTime(
    epochMs: number,
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date(epochMs));

    return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;

    function part(type: Intl.DateTimeFormatPartTypes) {
        return parts.find(p => p.type === type)?.value ?? '';
    }
}
