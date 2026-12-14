import { afterEach, expect, test } from 'bun:test';

import type { CommandRunResult } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import {
    CLIENT_KEYS,
    runCommands,
    testAuthOptions,
    tokensValue,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

import type { FakeCalendarOptions } from './__fixtures__/fakeCalendar.js';
import { startFakeCalendar } from './__fixtures__/fakeCalendar.js';
import { defineCalendarCommands } from './defineCalendarCommands.js';

const EMAIL = 'me@example.com';
const TOKENS = defineSecret('CALENDAR_TOKENS');
// Not the machine's zone, so a time printed in the machine's zone fails the test.
const NEW_YORK = 'America/New_York';

const fakes: ReturnType<typeof startFakeCalendar>[] = [];

afterEach(async () => {
    const stopped = fakes.splice(0);
    await Promise.all(stopped.map(calendar => calendar.stop()));
    // No command, in any test, may create, change or delete anything.
    expect(stopped.flatMap(calendar => calendar.violations)).toEqual([]);
});

test('--help lists the Calendar commands', async () => {
    const calendar = fake({});

    const result = await run(calendar, ['--help']);

    expect(listedCommands(result)).toEqual(['accounts', 'auth', 'busy', 'events']);
});

test('events lists the range of the account calendar in --tz, all-day events as dates', async () => {
    const calendar = fake({
        calendars: {
            primary: {
                events: [
                    {
                        id: 'ev1',
                        summary: 'Weekly sync',
                        eventType: 'default',
                        start: { dateTime: '2026-12-15T09:00:00Z' },
                        end: { dateTime: '2026-12-15T09:30:00Z' },
                        organizer: { email: 'ann@example.com' },
                        attendees: [
                            { email: 'ann@example.com', responseStatus: 'accepted' },
                            { email: EMAIL, self: true, responseStatus: 'tentative' },
                        ],
                        hangoutLink: 'https://meet.google.com/abc-defg-hij',
                        location: 'Room 1',
                    },
                    {
                        id: 'ev2',
                        summary: 'Off',
                        eventType: 'outOfOffice',
                        start: { date: '2026-12-16' },
                        end: { date: '2026-12-18' },
                    },
                ],
            },
        },
    });

    const result = await run(calendar, [
        'calendar',
        'events',
        '--from',
        '2026-12-15',
        '--to',
        '2026-12-16',
        '--tz',
        NEW_YORK,
    ]);

    expect(result.errors).toBe('');
    expect(result.stdout).toBe(
        [
            'Events 2026-12-15 00:00 – 2026-12-17 00:00 (America/New_York):',
            '',
            'when: 2026-12-15 04:00–04:30',
            'title: Weekly sync',
            'response: tentative',
            'organizer: ann@example.com',
            'attendees: 2',
            'conference: https://meet.google.com/abc-defg-hij',
            'location: Room 1',
            'id: ev1',
            '',
            'when: 2026-12-16 – 2026-12-17 (all day)',
            'title: Off',
            'type: outOfOffice',
            'id: ev2',
            '',
        ].join('\n'),
    );
    const list = calendar.requests.find(request => request.path === '/calendars/primary/events');
    expect(Object.fromEntries(list?.query ?? [])).toMatchObject({
        timeMin: '2026-12-15T05:00:00.000Z',
        timeMax: '2026-12-17T05:00:00.000Z',
        singleEvents: 'true',
        orderBy: 'startTime',
    });
});

test('busy prints merged busy times and absences, never titles, and names a calendar Google refuses', async () => {
    const calendar = fake({
        calendars: {
            'ann@example.com': {
                busy: [
                    { start: '2026-12-15T14:00:00Z', end: '2026-12-15T15:00:00Z' },
                    { start: '2026-12-15T14:30:00Z', end: '2026-12-15T16:00:00Z' },
                    { start: '2026-12-15T16:00:00Z', end: '2026-12-15T16:30:00Z' },
                ],
                events: [
                    {
                        summary: 'Surgery at St. Mary',
                        eventType: 'outOfOffice',
                        start: { dateTime: '2026-12-15T18:00:00Z' },
                        end: { dateTime: '2026-12-15T22:00:00Z' },
                    },
                    {
                        summary: 'Secret project',
                        eventType: 'default',
                        start: { dateTime: '2026-12-15T14:00:00Z' },
                        end: { dateTime: '2026-12-15T15:00:00Z' },
                    },
                ],
            },
            'bob@example.com': { eventsStatus: 403 },
            'carol@example.com': {},
        },
    });

    const result = await run(calendar, [
        'calendar',
        'busy',
        'ann@example.com',
        'bob@example.com',
        'ghost@example.com',
        'carol@example.com',
        '--from',
        '2026-12-15',
        '--to',
        '2026-12-15',
        '--tz',
        NEW_YORK,
    ]);

    expect(result.errors).toBe('');
    expect(result.stdout).toBe(
        [
            'Busy times 2026-12-15 00:00 – 2026-12-16 00:00 (America/New_York):',
            '',
            'ann@example.com',
            '  2026-12-15 09:00–11:30  busy',
            '  2026-12-15 13:00–17:00  away',
            '',
            'bob@example.com',
            '  free',
            '  note: out-of-office not readable (HTTP 403)',
            '',
            'ghost@example.com: not readable (notFound)',
            '',
            'carol@example.com',
            '  free',
            '',
        ].join('\n'),
    );
    expect(result.stdout).not.toContain('Surgery');
    expect(result.stdout).not.toContain('Secret');
    const eventReads = calendar.requests.filter(request => request.path.endsWith('/events'));
    expect(eventReads.map(request => request.query.getAll('eventTypes'))).toEqual([
        ['outOfOffice'],
        ['outOfOffice'],
        ['outOfOffice'],
    ]);
    expect(eventReads.map(request => request.query.get('fields'))).toEqual([
        'nextPageToken, items(start, end)',
        'nextPageToken, items(start, end)',
        'nextPageToken, items(start, end)',
    ]);
});

test('busy splits more calendars than one free/busy query takes', async () => {
    const ids = Array.from({ length: 51 }, (_, index) => `person${index}@example.com`);
    const calendar = fake({ calendars: Object.fromEntries(ids.map(id => [id, {}])) });

    const result = await run(calendar, ['calendar', 'busy', ...ids, '--from', '2026-12-15', '--tz', NEW_YORK]);

    expect(result.errors).toBe('');
    expect(result.stdout).not.toContain('not readable');
    expect(result.stdout.match(/^ {2}free$/gm)).toHaveLength(51);
});

function fake(options: Omit<FakeCalendarOptions, 'email'>) {
    const calendar = startFakeCalendar({ email: EMAIL, ...options });
    fakes.push(calendar);
    return calendar;
}

function run(calendar: ReturnType<typeof startFakeCalendar>, args: string[]) {
    const store = createMemoryStore({ id: 'only', data: { ...CLIENT_KEYS, [TOKENS.name]: tokensValue(EMAIL) } });
    const commands = defineCalendarCommands({
        auth: testAuthOptions({ store: store.store, tokens: TOKENS, accounts: ['*@example.com'] }),
    });

    return runCommands({ commands, args, endpoints: calendar.endpoints });
}

function listedCommands(result: CommandRunResult) {
    return [...result.stdout.matchAll(/^\s+nzyme calendar ([a-z]+)\b/gm)].map(match => match[1]).toSorted();
}
