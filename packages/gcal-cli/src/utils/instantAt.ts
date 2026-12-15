/**
 * The instant a time of day, in minutes since midnight, falls on a date in the time zone.
 * Minutes are added to the clock, so `24:00` is the next midnight and a DST change on that day
 * does not shift the time; a time the change skips moves forward by the gap.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function instantAt(date: Temporal.PlainDate, minutes: number, timeZone: string): number {
    return date.toPlainDateTime().add({ minutes }).toZonedDateTime(timeZone, { disambiguation: 'compatible' })
        .epochMilliseconds;
}
