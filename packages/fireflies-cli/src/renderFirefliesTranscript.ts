import type { FirefliesSentence, FirefliesTranscript } from './FirefliesTypes.js';
import { formatLocalDateTime } from './utils/formatLocalDateTime.js';
import { formatMinutes } from './utils/formatMinutes.js';

/** Options of {@link renderFirefliesTranscript}. */
export interface RenderFirefliesTranscriptOptions {
    /** The IANA time zone the meeting's date and time are written in. */
    timeZone: string;
}

/**
 * Renders a meeting as one Markdown document: a `# <YYYY-MM-DD HH:MM> <title>` heading (the title
 * Outline's sync takes, sorting by date), a header naming the date, duration, participants and the
 * Fireflies meeting id, Fireflies' summary when it has one, and the transcript with consecutive
 * sentences of one speaker merged into one paragraph.
 * @__NO_SIDE_EFFECTS__
 */
export function renderFirefliesTranscript(
    transcript: FirefliesTranscript,
    options: RenderFirefliesTranscriptOptions,
): string {
    const when = transcript.date == null ? 'unknown date' : formatLocalDateTime(transcript.date, options.timeZone);
    const title = (transcript.title ?? '').replace(/\s+/g, ' ').trim() || 'Untitled meeting';
    const participants = listParticipants(transcript);
    const meetingLine = transcript.transcript_url
        ? `Fireflies meeting: ${transcript.id} (${transcript.transcript_url})`
        : `Fireflies meeting: ${transcript.id}`;

    const blocks = [
        `# ${when} ${title}`,
        [
            `- Date: ${when} (${options.timeZone})`,
            `- Duration: ${formatMinutes(transcript.duration)} min`,
            `- Participants: ${participants.length > 0 ? participants.join(', ') : 'unknown'}`,
            `- ${meetingLine}`,
        ].join('\n'),
    ];

    const overview = transcript.summary?.overview?.trim() ?? '';
    const actionItems = transcript.summary?.action_items?.trim() ?? '';
    if (overview || actionItems) {
        blocks.push('## Summary');
        if (overview) {
            blocks.push(overview);
        }
        if (actionItems) {
            blocks.push('### Action items', actionItems);
        }
    }

    const paragraphs = mergeSpeakerTurns(transcript.sentences ?? []);
    blocks.push('## Transcript', ...(paragraphs.length > 0 ? paragraphs : ['_No transcript._']));

    return blocks.join('\n\n') + '\n';
}

/**
 * The attendees from the invite as `Name <email>`, then any participant e-mail the invite did not
 * list. Fireflies has been seen packing several addresses into one `participants` entry, comma-joined.
 */
function listParticipants(transcript: FirefliesTranscript): string[] {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const attendee of transcript.meeting_attendees ?? []) {
        const name = attendee?.displayName?.trim() || attendee?.name?.trim() || '';
        const email = attendee?.email?.trim() ?? '';
        if (email) {
            if (seen.has(email.toLowerCase())) {
                continue;
            }
            seen.add(email.toLowerCase());
        }
        if (name && email) {
            result.push(`${name} <${email}>`);
        } else if (name || email) {
            result.push(name || email);
        }
    }

    for (const entry of transcript.participants ?? []) {
        for (const email of (entry ?? '').split(',')) {
            const trimmed = email.trim();
            if (trimmed && !seen.has(trimmed.toLowerCase())) {
                seen.add(trimmed.toLowerCase());
                result.push(trimmed);
            }
        }
    }

    return result;
}

/** One `**Name** [mm:ss]: …` paragraph per run of consecutive sentences by the same speaker. */
function mergeSpeakerTurns(sentences: (FirefliesSentence | null)[]): string[] {
    const turns: { speaker: string; start: number; texts: string[] }[] = [];

    for (const sentence of sentences) {
        const text = sentence?.text?.trim();
        if (!text) {
            continue;
        }

        const speaker = sentence?.speaker_name?.trim() || 'Unknown speaker';
        const last = turns.at(-1);
        if (last?.speaker === speaker) {
            last.texts.push(text);
        } else {
            turns.push({ speaker, start: Number(sentence?.start_time ?? 0), texts: [text] });
        }
    }

    return turns.map(turn => `**${turn.speaker}** [${formatOffset(turn.start)}]: ${turn.texts.join(' ')}`);
}

/** Seconds from the start as `mm:ss`; minutes keep counting past an hour (`75:02`). */
function formatOffset(seconds: number): string {
    const total = Number.isFinite(seconds) ? Math.max(Math.floor(seconds), 0) : 0;
    const minutes = Math.floor(total / 60);
    return `${String(minutes).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
