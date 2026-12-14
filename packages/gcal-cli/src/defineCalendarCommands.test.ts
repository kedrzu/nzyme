import { afterEach, expect, test } from 'bun:test';

import type { CommandRunResult } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import {
    CLIENT_KEYS,
    runCommands,
    testAuthOptions,
    tokensValue,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';
import { defineService } from '@nzyme/ioc/Service.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

import type { FakeCalendarOptions } from './__fixtures__/fakeCalendar.js';
import { startFakeCalendar } from './__fixtures__/fakeCalendar.js';
import type { CalendarPeople, CalendarPerson } from './CalendarPeople.js';
import { defineCalendarCommands } from './defineCalendarCommands.js';

const EMAIL = 'me@example.com';
const TOKENS = defineSecret('CALENDAR_TOKENS');
// Not the machine's zone, so a time printed in the machine's zone fails the test.
const NEW_YORK = 'America/New_York';
const WARSAW = 'Europe/Warsaw';
const NINE_TO_FIVE: CalendarPerson['workingHours'] = {
    mon: [['09:00', '17:00']],
    tue: [['09:00', '17:00']],
    wed: [['09:00', '17:00']],
    thu: [['09:00', '17:00']],
    fri: [['09:00', '17:00']],
};

const fakes: ReturnType<typeof startFakeCalendar>[] = [];

afterEach(async () => {
    const stopped = fakes.splice(0);
    await Promise.all(stopped.map(calendar => calendar.stop()));
    // No command, in any test, may create, change or delete anything.
    expect(stopped.flatMap(calendar => calendar.violations)).toEqual([]);
});

test('--help lists the Calendar commands, slots and timezone only with a people list', async () => {
    const calendar = fake({});

    const without = await run(calendar, ['--help']);
    const withPeople = await run(calendar, ['--help'], []);

    expect(listedCommands(without)).toEqual(['accounts', 'auth', 'busy', 'events']);
    expect(listedCommands(withPeople)).toEqual(['accounts', 'auth', 'busy', 'events', 'slots', 'timezone']);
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

test("slots avoid busy and away times of every calendar of everyone, within everyone's hours, and warn of what is unknown", async () => {
    const calendar = fake({
        calendars: {
            [EMAIL]: {},
            'me.private@gmail.com': {
                busy: [{ start: '2099-01-05T14:00:00Z', end: '2099-01-05T14:30:00Z' }],
                events: [
                    {
                        summary: 'Dentist',
                        start: { dateTime: '2099-01-05T14:00:00Z' },
                        end: { dateTime: '2099-01-05T14:30:00Z' },
                    },
                ],
            },
            'ann@example.com': {
                events: [
                    {
                        summary: 'Surgery at St. Mary',
                        eventType: 'outOfOffice',
                        start: { dateTime: '2099-01-05T15:30:00Z' },
                        end: { dateTime: '2099-01-05T16:00:00Z' },
                    },
                ],
            },
            'bob@example.com': { busy: [{ start: '2099-01-05T14:30:00Z', end: '2099-01-05T15:00:00Z' }] },
        },
    });
    const people: CalendarPerson[] = [
        { email: EMAIL, privateCalendars: ['me.private@gmail.com'], workingHours: NINE_TO_FIVE, timeZone: WARSAW },
        // Not shared with the account: free/busy answers notFound for it.
        {
            email: 'ann@example.com',
            privateCalendars: ['ann.family@gmail.com'],
            workingHours: NINE_TO_FIVE,
            timeZone: NEW_YORK,
        },
    ];

    // Monday 5 January 2099: Warsaw 9–17 is 08:00–16:00 UTC, New York 9–17 is 14:00–22:00 UTC.
    const result = await run(
        calendar,
        [
            'calendar',
            'slots',
            '--with',
            'Ann@example.com',
            '--with',
            'bob@example.com',
            '--from',
            '2099-01-05',
            '--to',
            '2099-01-05',
            '--step',
            '30m',
            '--tz',
            WARSAW,
        ],
        people,
    );

    expect(result.errors).toBe('');
    expect(result.stdout).toBe(
        [
            'Free 30m slots 2099-01-05 00:00 – 2099-01-06 00:00 (Europe/Warsaw) for me@example.com, ann@example.com, bob@example.com:',
            '',
            'warning: calendar ann.family@gmail.com of ann@example.com is not readable (notFound): it is left out.',
            'warning: bob@example.com is not on the people list: only their work calendar is checked, at any hour of the day.',
            '',
            '2099-01-05 16:00–16:30',
            '  me@example.com: 2099-01-05 16:00–16:30 (Europe/Warsaw)',
            '  ann@example.com: 2099-01-05 10:00–10:30 (America/New_York)',
            '  bob@example.com: time zone unknown',
            '',
        ].join('\n'),
    );
    expect(result.stdout).not.toContain('Dentist');
    expect(result.stdout).not.toContain('Surgery');
});

test('slots start on the step grid of the local clock, in a zone half an hour off UTC', async () => {
    const calendar = fake({ calendars: { [EMAIL]: {} } });
    const kolkata = 'Asia/Kolkata';
    const people: CalendarPerson[] = [
        { email: EMAIL, privateCalendars: [], workingHours: NINE_TO_FIVE, timeZone: kolkata },
    ];

    const result = await run(
        calendar,
        [
            'calendar',
            'slots',
            '--from',
            '2099-01-05',
            '--to',
            '2099-01-05',
            '--step',
            '1h',
            '--limit',
            '2',
            '--tz',
            kolkata,
        ],
        people,
    );

    expect(result.errors).toBe('');
    // 09:00 local is 03:30 UTC: a grid counted from UTC midnight would offer 09:30 first.
    expect(result.stdout).toContain('2099-01-05 09:00–09:30\n');
    expect(result.stdout).toContain('2099-01-05 10:00–10:30\n');
});

test('timezone publishes the machine time zone when the entry holds another, then reports it current', async () => {
    const calendar = fake({});
    const machineZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const oldZone = machineZone === 'Pacific/Kiritimati' ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati';
    const people: CalendarPerson[] = [
        { email: EMAIL, privateCalendars: [], workingHours: NINE_TO_FIVE, timeZone: oldZone },
        { email: 'ann@example.com', privateCalendars: [], workingHours: NINE_TO_FIVE, timeZone: NEW_YORK },
    ];

    const changed = await run(calendar, ['calendar', 'timezone'], people);
    const current = await run(calendar, ['calendar', 'timezone'], people);

    expect(changed.errors).toBe('');
    expect(changed.stdout).toBe(`Time zone of ${EMAIL}: ${oldZone} → ${machineZone}\n`);
    expect(current.stdout).toBe(`Time zone of ${EMAIL} is current: ${machineZone}\n`);
    expect(people.map(person => person.timeZone)).toEqual([machineZone, NEW_YORK]);
});

function fake(options: Omit<FakeCalendarOptions, 'email'>) {
    const calendar = startFakeCalendar({ email: EMAIL, ...options });
    fakes.push(calendar);
    return calendar;
}

/** Runs the commands; with `people`, a people list kept in that array, which `timezone` updates in place. */
function run(calendar: ReturnType<typeof startFakeCalendar>, args: string[], people?: CalendarPerson[]) {
    const store = createMemoryStore({ id: 'only', data: { ...CLIENT_KEYS, [TOKENS.name]: tokensValue(EMAIL) } });
    const commands = defineCalendarCommands({
        auth: testAuthOptions({ store: store.store, tokens: TOKENS, accounts: ['*@example.com'] }),
        people: people && peopleService(people),
    });

    return runCommands({ commands, args, endpoints: calendar.endpoints });
}

function listedCommands(result: CommandRunResult) {
    return [...result.stdout.matchAll(/^\s+nzyme calendar ([a-z]+)\b/gm)].map(match => match[1]).toSorted();
}

function peopleService(people: CalendarPerson[]) {
    return defineService<CalendarPeople>({
        name: 'TestCalendarPeople',
        setup: () => ({
            list: () => Promise.resolve(people.map(person => ({ ...person }))),
            setTimeZone(email, timeZone) {
                const person = people.find(entry => entry.email === email);
                if (person) {
                    person.timeZone = timeZone;
                }

                return Promise.resolve();
            },
        }),
    });
}
