/**
 * The parts of Fireflies' GraphQL schema this package reads, as documented at
 * https://docs.fireflies.ai/schema/transcript. Every field is optional or nullable: a query selects
 * only some of them, and Fireflies returns null for what it does not have.
 */

/** One meeting (a "transcript" in Fireflies' API). */
export interface FirefliesTranscript {
    id: string;
    title?: string | null;
    /** When the meeting took place, in milliseconds since the epoch. */
    date?: number | null;
    /** Length in minutes; the API has returned it both as a number and as a numeric string. */
    duration?: number | string | null;
    organizer_email?: string | null;
    /** Participants' e-mail addresses, guests without a Fireflies account included. */
    participants?: (string | null)[] | null;
    meeting_attendees?: (FirefliesMeetingAttendee | null)[] | null;
    /** The meeting's page in the Fireflies app. */
    transcript_url?: string | null;
    sentences?: (FirefliesSentence | null)[] | null;
    summary?: FirefliesSummary | null;
    meeting_info?: FirefliesMeetingInfo | null;
}

/** A meeting attendee from the calendar invite. */
export interface FirefliesMeetingAttendee {
    displayName?: string | null;
    name?: string | null;
    email?: string | null;
}

/** One transcribed sentence. */
export interface FirefliesSentence {
    speaker_name?: string | null;
    text?: string | null;
    /** Seconds from the meeting's start; the schema types it as a string, the API sends a number. */
    start_time?: number | string | null;
}

/** Fireflies' AI summary of a meeting; each field is Markdown-ish text. */
export interface FirefliesSummary {
    overview?: string | null;
    /** The action items as one block of text, not a list. */
    action_items?: string | null;
}

/** Processing metadata of a meeting. */
export interface FirefliesMeetingInfo {
    /** `processing`, `processed`, `failed` or `skipped`; `processed` means the summary is ready. */
    summary_status?: string | null;
}
