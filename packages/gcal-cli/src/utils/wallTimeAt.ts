/** A wall-clock date and time, as a clock in some time zone shows it. Months count from 1. */
export interface WallTime {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

/**
 * The wall-clock time an instant shows in an IANA time zone, to the second.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function wallTimeAt(epochMs: number, timeZone: string): WallTime {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hourCycle: 'h23',
    }).formatToParts(new Date(epochMs));

    return {
        year: part('year'),
        month: part('month'),
        day: part('day'),
        hour: part('hour'),
        minute: part('minute'),
        second: part('second'),
    };

    function part(type: Intl.DateTimeFormatPartTypes) {
        return Number(parts.find(p => p.type === type)?.value);
    }
}
