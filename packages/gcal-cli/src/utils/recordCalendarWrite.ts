import type { CalendarJournal, CalendarJournalEntry } from '../CalendarJournal.js';

/**
 * Records a write the command made in the product's journal, if it has one. Google has already accepted
 * the write, so a failure cannot be undone here: it becomes an error carrying the whole entry, which the
 * command reports after printing what it wrote, so the agent sees both and can record the entry itself.
 * @util
 */
export async function recordCalendarWrite(
    journal: CalendarJournal | undefined,
    entry: CalendarJournalEntry,
): Promise<void> {
    if (!journal) {
        return;
    }

    try {
        await journal.record(entry);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
            `The ${entry.command} of event ${entry.eventId} was made in Google Calendar, but recording it in the journal failed (${reason}). The entry not recorded: ${JSON.stringify(entry)}`,
            { cause: error },
        );
    }
}
