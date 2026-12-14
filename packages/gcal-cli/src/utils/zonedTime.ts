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
 * The instant a wall-clock time in an IANA time zone stands for. Fields past their range roll over
 * (`day: 32` is the next month's first), so a date shifted by whole days keeps its clock time across a
 * DST change. A time a DST change skips resolves to a time near it.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function zonedTimeToEpoch(wall: WallTime, timeZone: string): number {
    const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
    const guess = asUtc - offsetAt(asUtc, timeZone);
    // The offset at the guess is the right one unless a DST change lies between the two instants.
    return asUtc - offsetAt(guess, timeZone);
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

/** The zone's offset from UTC at an instant, in milliseconds (positive east of Greenwich). */
function offsetAt(epochMs: number, timeZone: string) {
    const whole = Math.floor(epochMs / 1000) * 1000;
    const wall = wallTimeAt(whole, timeZone);
    return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - whole;
}
