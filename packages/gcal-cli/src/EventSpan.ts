/**
 * When an event takes place: a timed event as instants (epoch milliseconds), an all-day one as dates
 * (`2026-12-20`), `end` exclusive in both, as Google keeps it.
 */
export type EventSpan = TimedEventSpan | AllDayEventSpan;

/** A timed event's span, epoch milliseconds, `end` exclusive. */
export interface TimedEventSpan {
    allDay: false;
    start: number;
    end: number;
}

/** An all-day event's days, `YYYY-MM-DD`, `end` the day after the last one. */
export interface AllDayEventSpan {
    allDay: true;
    start: string;
    end: string;
}
