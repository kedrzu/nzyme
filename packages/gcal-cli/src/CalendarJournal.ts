import type { calendar_v3 } from '@googleapis/calendar';

/** The command that wrote an event. */
export type CalendarJournalCommand = 'create' | 'update' | 'delete';

/** One write to an event, enough to undo it: the event as Google held it before and after. */
export interface CalendarJournalEntry {
    /** When the write was made, ISO 8601 in UTC. */
    at: string;
    command: CalendarJournalCommand;
    /** The account the command acted as. */
    account: string;
    /** The calendar written to; `primary` is recorded as its real id, the account's address. */
    calendarId: string;
    /** The event written; with `--series`, the series' id. */
    eventId: string;
    /** The whole event as Google returned it before the write; `null` for `create`. */
    before: calendar_v3.Schema$Event | null;
    /** The whole event as Google returned it after the write; `null` for `delete`. */
    after: calendar_v3.Schema$Event | null;
}

/**
 * Where the product keeps a record of every event the commands wrote, an injectable service passed as
 * the `journal` option. `create`, `update` and `delete` call it once per write Google accepted, never for
 * a run that wrote nothing (`Already exists`, `Already as asked`, `Already deleted`).
 */
export interface CalendarJournal {
    /** Stores the entry durably before resolving; a rejection fails the command after the write. */
    record(entry: CalendarJournalEntry): Promise<void>;
}
