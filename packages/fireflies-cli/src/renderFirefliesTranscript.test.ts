import { expect, test } from 'bun:test';

import type { FirefliesTranscript } from './FirefliesTypes.js';
import { renderFirefliesTranscript } from './renderFirefliesTranscript.js';

/** 2026-12-09 13:05:00 UTC: 14:05 in Warsaw, 08:05 in New York. */
const DATE = Date.UTC(2026, 11, 9, 13, 5);

const MEETING: FirefliesTranscript = {
    id: '01JMEET',
    title: 'Weekly\nsync',
    date: DATE,
    duration: '45.4',
    participants: ['anna@example.com', 'bob@example.com,carol@example.com', 'ANNA@example.com'],
    meeting_attendees: [
        { displayName: 'Anna Nowak', email: 'anna@example.com' },
        { name: 'Bob', email: null },
    ],
    transcript_url: 'https://app.fireflies.ai/view/01JMEET',
    sentences: [
        { speaker_name: 'Anna Nowak', text: 'Hello everyone.', start_time: 1.4 },
        { speaker_name: 'Anna Nowak', text: 'Let us start.', start_time: 3 },
        { speaker_name: 'Bob', text: 'Sure.', start_time: '62.9' },
        { speaker_name: 'Bob', text: '  ', start_time: 64 },
        { speaker_name: null, text: 'Who said that?', start_time: 4502 },
        { speaker_name: 'Anna Nowak', text: 'Me.', start_time: 4510 },
    ],
    summary: { overview: 'We planned the week.\n', action_items: '**Anna Nowak**\nSend the notes (00:12)' },
};

test('renders the heading and header in the time zone, the summary, and one paragraph per speaker turn', () => {
    const expected = [
        '# 2026-12-09 14:05 Weekly sync',
        '',
        '- Date: 2026-12-09 14:05 (Europe/Warsaw)',
        '- Duration: 45.4 min',
        '- Participants: Anna Nowak <anna@example.com>, Bob, bob@example.com, carol@example.com',
        '- Fireflies meeting: 01JMEET (https://app.fireflies.ai/view/01JMEET)',
        '',
        '## Summary',
        '',
        'We planned the week.',
        '',
        '### Action items',
        '',
        '**Anna Nowak**\nSend the notes (00:12)',
        '',
        '## Transcript',
        '',
        '**Anna Nowak** [00:01]: Hello everyone. Let us start.',
        '',
        '**Bob** [01:02]: Sure.',
        '',
        '**Unknown speaker** [75:02]: Who said that?',
        '',
        '**Anna Nowak** [75:10]: Me.',
        '',
    ].join('\n');

    expect(renderFirefliesTranscript(MEETING, { timeZone: 'Europe/Warsaw' })).toBe(expected);
});

test('the date follows the time zone it is given', () => {
    const rendered = renderFirefliesTranscript(MEETING, { timeZone: 'America/New_York' });

    expect(rendered.split('\n')[0]).toBe('# 2026-12-09 08:05 Weekly sync');
});

test('leaves the summary out when Fireflies has none', () => {
    const rendered = renderFirefliesTranscript(
        { ...MEETING, summary: { overview: ' ', action_items: null } },
        { timeZone: 'Europe/Warsaw' },
    );

    expect(rendered).not.toContain('## Summary');
    expect(rendered).toContain('## Transcript');
});
