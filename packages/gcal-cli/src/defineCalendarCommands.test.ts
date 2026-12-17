import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import type { calendar_v3 } from '@googleapis/calendar';

import type { CommandRunResult } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import {
    CLIENT_KEYS,
    runCommands,
    testAuthOptions,
    tokensValue,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { defineService } from '@nzyme/ioc/Service.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

import type { FakeCalendar, FakeCalendarOptions } from './__fixtures__/fakeCalendar.js';
import { startFakeCalendar } from './__fixtures__/fakeCalendar.js';
import type { CalendarJournal, CalendarJournalEntry } from './CalendarJournal.js';
import type { CalendarPeople, CalendarPerson } from './CalendarPeople.js';
import { defineCalendarCommands } from './defineCalendarCommands.js';
import { defineCalendarFileJournal } from './defineCalendarFileJournal.js';
import { parseTimeZone } from './utils/parseTimeZone.js';

const EMAIL = 'me@example.com';
const TOKENS = defineSecret('CALENDAR_TOKENS');
// Not the machine's zone, so a time printed in the machine's zone fails the test.
const NEW_YORK = 'America/New_York';
const WARSAW = 'Europe/Warsaw';
/** A secondary calendar of the account, as Google names a group calendar. */
const REMINDERS = 'ee74reminders@group.calendar.google.com';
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
    // No command, in any test, may make a call outside reading, writing events and free/busy.
    expect(stopped.flatMap(calendar => calendar.violations)).toEqual([]);
});

test('--help lists the Calendar commands, slots and timezone only with a people list', async () => {
    const calendar = fake({});

    const without = await run(calendar, ['--help']);
    const withPeople = await run(calendar, ['--help'], []);

    expect(listedCommands(without)).toEqual(['accounts', 'auth', 'busy', 'create', 'delete', 'events', 'update']);
    expect(listedCommands(withPeople)).toEqual([
        'accounts',
        'auth',
        'busy',
        'create',
        'delete',
        'events',
        'slots',
        'timezone',
        'update',
    ]);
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

test('busy fails when Google rate-limits an out-of-office read, instead of calling it not readable', async () => {
    const calendar = fake({
        calendars: { 'bob@example.com': { eventsStatus: 403, eventsMessage: 'Rate Limit Exceeded' } },
    });

    const result = await run(calendar, [
        'calendar',
        'busy',
        'bob@example.com',
        '--from',
        '2026-12-15',
        '--tz',
        NEW_YORK,
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain('Rate Limit Exceeded');
    expect(result.stdout).not.toContain('not readable');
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

test('create invites exactly the attendees named, through Google, at the time read in --tz, with a Meet link', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });

    const result = await run(calendar, [
        'calendar',
        'create',
        '--title',
        'Weekly sync',
        '--start',
        '2026-12-15T10:00',
        '--duration',
        '30m',
        '--with',
        'Ann@example.com',
        '--with',
        'bob@example.com, ann@example.com',
        '--with',
        EMAIL,
        '--meet',
        '--tz',
        NEW_YORK,
    ]);

    expect(result.errors).toBe('');
    const [event, ...others] = calendars.primary?.events ?? [];
    expect(others).toEqual([]);
    // Each named once, the account itself not invited to its own event, nobody else.
    expect(event?.attendees).toEqual([{ email: 'ann@example.com' }, { email: 'bob@example.com' }]);
    expect(event?.start).toEqual({ dateTime: '2026-12-15T15:00:00.000Z', timeZone: NEW_YORK });
    expect(event?.end).toEqual({ dateTime: '2026-12-15T15:30:00.000Z', timeZone: NEW_YORK });
    const insert = calendar.requests.find(request => request.method === 'POST');
    // Google emails the invitations only when asked to.
    expect(insert?.query.get('sendUpdates')).toBe('all');
    expect(result.stdout).toBe(
        [
            'Created:',
            'when: 2026-12-15 10:00–10:30 (America/New_York)',
            'title: Weekly sync',
            'attendees: ann@example.com, bob@example.com',
            `meet: ${event?.hangoutLink}`,
            `link: ${event?.htmlLink}`,
            `id: ${event?.id}`,
            '',
        ].join('\n'),
    );
    expect(event?.hangoutLink).toStartWith('https://meet.google.com/');
});

test('create run again for the same event prints the one created before instead of inviting twice', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });
    const event = ['calendar', 'create', '--title', 'Weekly sync', '--start', '2026-12-15T10:00', '--tz', NEW_YORK];

    const first = await run(calendar, [...event, '--duration', '30m', '--with', 'ann@example.com,bob@example.com']);
    // The same event: attendees in another order, its end instead of its length.
    const retry = await run(calendar, [
        ...event,
        '--end',
        '2026-12-15T10:30',
        '--with',
        'bob@example.com,ann@example.com',
    ]);
    const other = await run(calendar, [...event, '--duration', '30m', '--with', 'ann@example.com']);

    expect([first.errors, retry.errors, other.errors]).toEqual(['', '', '']);
    const events = calendars.primary?.events ?? [];
    expect(events.map(created => created.attendees?.map(attendee => attendee.email))).toEqual([
        ['ann@example.com', 'bob@example.com'],
        ['ann@example.com'],
    ]);
    expect(retry.stdout).toStartWith('Already exists, created by an earlier run:\n');
    expect(retry.stdout).toContain('attendees: ann@example.com, bob@example.com\n');
    expect(retry.stdout).toEndWith(`id: ${events[0]?.id}\n`);
});

test('create refuses to pass off a deleted event with the same details as existing', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });
    const args = ['calendar', 'create', '--title', 'Sync', '--start', '2026-12-15T10:00Z', '--duration', '1h'];

    await run(calendar, args);
    const [deleted] = calendars.primary?.events ?? [];
    if (deleted) {
        deleted.status = 'cancelled';
    }

    const result = await run(calendar, args);

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain(`This event was created before and then deleted (id ${deleted?.id})`);
    expect(calendars.primary?.events).toHaveLength(1);
});

test('slots and create refuse a --with value that is not an email address, before asking Google anything', async () => {
    const calendar = fake({ calendars: { [EMAIL]: {} } });
    const people: CalendarPerson[] = [
        { email: EMAIL, privateCalendars: [], workingHours: NINE_TO_FIVE, timeZone: 'Europe/Warsaw' },
    ];

    const slots = await run(calendar, ['calendar', 'slots', '--with', 'ann'], people);
    const create = await run(calendar, [
        'calendar',
        'create',
        '--title',
        'Sync',
        '--start',
        '2099-01-05T10:00',
        '--duration',
        '30m',
        '--with',
        'ann',
    ]);

    expect(slots.exitCode).toBe(1);
    expect(slots.errors).toContain('--with must be an email address, got "ann".');
    expect(create.exitCode).toBe(1);
    expect(create.errors).toContain('--with must be an email address, got "ann".');
});

test('timezone publishes the machine time zone when the entry holds another, then reports it current', async () => {
    const calendar = fake({});
    const machineZone = parseTimeZone(undefined);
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

test('update moves an own event keeping its length, invites and uninvites keeping the others answers, adds Meet, notifies', async () => {
    const calendars = { primary: { events: [ownEvent('ev1')] } };
    const calendar = fake({ calendars });

    const result = await run(calendar, [
        'calendar',
        'update',
        'ev1',
        '--start',
        '2026-12-15T11:00',
        '--add-attendee',
        'Carol@example.com',
        '--add-attendee',
        'ann@example.com',
        '--remove-attendee',
        'bob@example.com',
        '--meet',
        '--tz',
        NEW_YORK,
    ]);

    expect(result.errors).toBe('');
    const [event] = calendars.primary.events;
    expect(event?.start).toEqual({ dateTime: '2026-12-15T16:00:00.000Z', timeZone: NEW_YORK });
    expect(event?.end).toEqual({ dateTime: '2026-12-15T16:30:00.000Z', timeZone: NEW_YORK });
    expect(event?.attendees).toEqual([
        { email: EMAIL, self: true, responseStatus: 'accepted' },
        { email: 'ann@example.com', responseStatus: 'accepted' },
        { email: 'carol@example.com' },
    ]);
    expect(event?.hangoutLink).toStartWith('https://meet.google.com/');
    expect(writes(calendar).map(request => request.query.get('sendUpdates'))).toEqual(['all']);
    expect(result.stdout).toBe(
        [
            'Updated:',
            'when: 2026-12-15 11:00–11:30 (America/New_York)',
            'title: Sync',
            'attendees: ann@example.com, carol@example.com',
            `meet: ${event?.hangoutLink}`,
            `link: ${event?.htmlLink}`,
            'id: ev1',
            '',
        ].join('\n'),
    );
});

test('update run again changes and notifies nothing more; --no-notify and --no-meet', async () => {
    const calendars = {
        primary: { events: [{ ...ownEvent('ev1'), hangoutLink: 'https://meet.google.com/abc', conferenceData: {} }] },
    };
    const calendar = fake({ calendars });
    const args = [
        'calendar',
        'update',
        'ev1',
        '--title',
        'Retro',
        '--end',
        '2026-12-15T10:00Z',
        '--no-meet',
        '--no-notify',
    ];

    const first = await run(calendar, args);
    const retry = await run(calendar, args);

    expect([first.errors, retry.errors]).toEqual(['', '']);
    const [event] = calendars.primary.events;
    expect(event?.summary).toBe('Retro');
    expect(event?.end?.dateTime).toBe('2026-12-15T10:00:00.000Z');
    expect(event?.hangoutLink).toBeUndefined();
    expect(writes(calendar).map(request => request.query.get('sendUpdates'))).toEqual(['none']);
    expect(retry.stdout).toStartWith('Already as asked, nothing changed:\n');
});

test('update and delete refuse an event someone else organizes, before writing anything', async () => {
    const event = { ...ownEvent('ev1'), organizer: { email: 'ann@example.com' } };
    const calendar = fake({ calendars: { primary: { events: [event] } } });

    const update = await run(calendar, ['calendar', 'update', 'ev1', '--title', 'Mine now']);
    const removed = await run(calendar, ['calendar', 'delete', 'ev1']);

    for (const result of [update, removed]) {
        expect(result.exitCode).toBe(1);
        expect(result.errors).toContain('Event ev1 is organized by ann@example.com');
    }

    expect(writes(calendar)).toEqual([]);
    expect(event.status).toBe('confirmed');
});

test('update refuses before asking Google when nothing would change or an address is both added and removed', async () => {
    const calendar = fake({ calendars: { primary: { events: [ownEvent('ev1')] } } });

    const nothing = await run(calendar, ['calendar', 'update', 'ev1']);
    const both = await run(calendar, [
        'calendar',
        'update',
        'ev1',
        '--add-attendee',
        'a@example.com',
        '--remove-attendee',
        'A@example.com',
    ]);
    const invalid = await run(calendar, ['calendar', 'update', 'ev1', '--add-attendee', 'ann']);

    expect(nothing.errors).toContain('Nothing to change');
    expect(both.errors).toContain('both added and removed');
    expect(invalid.errors).toContain('--add-attendee must be an email address, got "ann"');
    expect(calendar.requests).toEqual([]);
});

test('an occurrence id changes that occurrence, --series the series, and a series id alone is refused', async () => {
    const calendars = { primary: { events: weeklySeries() } };
    const calendar = fake({ calendars });

    const occurrence = await run(calendar, ['calendar', 'update', OCCURRENCE, '--title', 'Just this once']);
    const series = await run(calendar, ['calendar', 'update', OCCURRENCE, '--series', '--title', 'Team sync']);
    const bare = await run(calendar, ['calendar', 'update', SERIES, '--title', 'Oops']);

    expect([occurrence.errors, series.errors]).toEqual(['', '']);
    expect(writes(calendar).map(request => request.path)).toEqual([
        `/calendars/primary/events/${OCCURRENCE}`,
        `/calendars/primary/events/${SERIES}`,
    ]);
    expect(bare.errors).toContain(`Event ${SERIES} is a recurring series: pass --series`);
});

test("update --series sets a time of day in the series' own time zone, whatever --tz and the occurrence named", async () => {
    const calendars = { primary: { events: weeklySeries() } };
    const calendar = fake({ calendars });
    const update = (...args: string[]) =>
        run(calendar, ['calendar', 'update', OCCURRENCE, '--series', ...args, '--tz', NEW_YORK]);

    const moved = await update('--start', '15:00');
    const longer = await update('--end', '16:30');
    const dateTime = await update('--start', '2026-12-15T15:00');

    expect([moved.errors, longer.errors]).toEqual(['', '']);
    const [series] = calendars.primary.events;
    // 15:00–16:30 Warsaw summer time on the series' first day, though --tz is New York and the occurrence
    // named was moved alone to 14:00.
    expect(series?.start).toEqual({ dateTime: '2026-10-20T13:00:00.000Z', timeZone: WARSAW });
    expect(series?.end).toEqual({ dateTime: '2026-10-20T14:30:00.000Z', timeZone: WARSAW });
    expect(dateTime.errors).toContain("With --series, --start must be a time of day (15:00) in the series' time zone");
});

test('delete cancels an own event and tells the attendees, run again it reports it deleted', async () => {
    const event = ownEvent('ev1');
    const calendar = fake({ calendars: { primary: { events: [event] } } });

    const first = await run(calendar, ['calendar', 'delete', 'ev1', '--tz', NEW_YORK]);
    const retry = await run(calendar, ['calendar', 'delete', 'ev1']);

    expect([first.errors, retry.errors]).toEqual(['', '']);
    expect(event.status).toBe('cancelled');
    expect(writes(calendar).map(request => [request.method, request.query.get('sendUpdates')])).toEqual([
        ['DELETE', 'all'],
    ]);
    expect(first.stdout).toStartWith('Deleted:\nwhen: 2026-12-15 04:00–04:30 (America/New_York)\ntitle: Sync\n');
    expect(retry.stdout).toBe('Already deleted: ev1\n');
});

test('delete an occurrence leaves the series; --series on that deleted occurrence deletes the series', async () => {
    const events = weeklySeries();
    const calendar = fake({ calendars: { primary: { events } } });

    const occurrence = await run(calendar, ['calendar', 'delete', OCCURRENCE, '--no-notify']);
    const series = await run(calendar, ['calendar', 'delete', OCCURRENCE, '--series']);

    expect([occurrence.errors, series.errors]).toEqual(['', '']);
    expect(writes(calendar).map(request => [request.path, request.query.get('sendUpdates')])).toEqual([
        [`/calendars/primary/events/${OCCURRENCE}`, 'none'],
        [`/calendars/primary/events/${SERIES}`, 'all'],
    ]);
    expect(events.map(event => event.status)).toEqual(['cancelled', 'cancelled']);
});

test('create on a secondary calendar: its own event there, located, journaled, apart from the same event on primary', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });
    const entries: CalendarJournalEntry[] = [];
    const args = [
        'calendar',
        'create',
        '--title',
        'Car inspection',
        '--start',
        '2026-12-20T10:00Z',
        '--duration',
        '1h',
    ];

    const secondary = await run(
        calendar,
        [...args, '--calendar', REMINDERS, '--location', 'Main St 1', '--tz', 'UTC'],
        undefined,
        memoryJournal(entries),
    );
    const primary = await run(calendar, args, undefined, memoryJournal(entries));
    const again = await run(calendar, [...args, '--calendar', REMINDERS], undefined, memoryJournal(entries));

    expect([secondary.errors, primary.errors, again.errors]).toEqual(['', '', '']);
    const [reminder] = calendars[REMINDERS]?.events ?? [];
    const [own] = calendars.primary?.events ?? [];
    expect(reminder?.id).not.toBe(own?.id);
    expect(reminder?.location).toBe('Main St 1');
    expect(calendars[REMINDERS]?.events).toHaveLength(1);
    expect(again.stdout).toStartWith('Already exists, created by an earlier run:\n');
    expect(secondary.stdout).toBe(
        [
            'Created:',
            'when: 2026-12-20 10:00–11:00 (UTC)',
            'title: Car inspection',
            'location: Main St 1',
            `link: ${reminder?.htmlLink}`,
            `id: ${reminder?.id}`,
            '',
        ].join('\n'),
    );
    // One entry per event written, none for the rerun; `primary` recorded as the account's address.
    expect(
        entries.map(({ command, calendarId, eventId, before, after }): unknown[] => [
            command,
            calendarId,
            eventId,
            before,
            after,
        ]),
    ).toEqual([
        ['create', REMINDERS, reminder?.id, null, reminder],
        ['create', EMAIL, own?.id, null, own],
    ]);
    expect(entries[0]?.account).toBe(EMAIL);
    expect(Date.parse(entries[0]?.at ?? '')).toBeGreaterThan(0);
});

test('create with a date makes an all-day event, --end its last day; --duration and mixed kinds are refused', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });
    const create = (...args: string[]) => run(calendar, ['calendar', 'create', '--title', 'Trip', ...args]);

    const oneDay = await create('--start', '2026-12-20', '--tz', NEW_YORK);
    const days = await create('--start', '2026-12-21', '--end', '2026-12-23');
    const duration = await create('--start', '2026-12-20', '--duration', '1h');
    const mixed = await create('--start', '2026-12-20', '--end', '2026-12-21T10:00');
    const backwards = await create('--start', '2026-12-20', '--end', '2026-12-19');

    expect([oneDay.errors, days.errors]).toEqual(['', '']);
    expect(calendars.primary?.events?.map(event => [event.start, event.end])).toEqual([
        [{ date: '2026-12-20' }, { date: '2026-12-21' }],
        [{ date: '2026-12-21' }, { date: '2026-12-24' }],
    ]);
    expect(oneDay.stdout).toStartWith('Created:\nwhen: 2026-12-20 (all day)\ntitle: Trip\n');
    expect(days.stdout).toContain('when: 2026-12-21 – 2026-12-23 (all day)\n');
    expect(duration.errors).toContain('--duration does not apply to an all-day event');
    expect(mixed.errors).toContain('--end must be a date (2026-12-20) for an all-day event');
    expect(backwards.errors).toContain('--end must not be before --start.');
});

test('update and delete act on a secondary calendar, journaling the event before and after', async () => {
    const event = { ...ownEvent('ev1'), organizer: { email: REMINDERS, self: true } };
    const calendars = { [REMINDERS]: { events: [event] } };
    const calendar = fake({ calendars });
    const entries: CalendarJournalEntry[] = [];
    const journal = memoryJournal(entries);
    const original = structuredClone(event);

    const update = ['calendar', 'update', 'ev1', '--calendar', REMINDERS, '--location', 'Room 2', '--no-notify'];
    const updated = await run(calendar, update, undefined, journal);
    const asAsked = await run(calendar, update, undefined, journal);
    const changed = structuredClone(event);
    const deleted = await run(calendar, ['calendar', 'delete', 'ev1', '--calendar', REMINDERS], undefined, journal);
    const gone = await run(calendar, ['calendar', 'delete', 'ev1', '--calendar', REMINDERS], undefined, journal);

    expect([updated.errors, asAsked.errors, deleted.errors, gone.errors]).toEqual(['', '', '', '']);
    expect(updated.stdout).toContain('location: Room 2\n');
    expect(asAsked.stdout).toStartWith('Already as asked');
    expect(gone.stdout).toBe('Already deleted: ev1\n');
    expect(writes(calendar).map(request => [request.method, request.path])).toEqual([
        ['PATCH', `/calendars/${encodeURIComponent(REMINDERS)}/events/ev1`],
        ['DELETE', `/calendars/${encodeURIComponent(REMINDERS)}/events/ev1`],
    ]);
    expect(
        entries.map(({ command, account, calendarId, eventId, before, after }): unknown[] => [
            command,
            account,
            calendarId,
            eventId,
            before,
            after,
        ]),
    ).toEqual([
        ['update', EMAIL, REMINDERS, 'ev1', original, changed],
        ['delete', EMAIL, REMINDERS, 'ev1', changed, null],
    ]);
});

test('update and delete refuse an invitation copied onto a secondary calendar: the organizer is not that calendar', async () => {
    // Google sets `organizer.self` only on the copy on the organizer's own calendar.
    const event = { ...ownEvent('ev1'), organizer: { email: 'ann@example.com' } };
    const calendar = fake({ calendars: { [REMINDERS]: { events: [event] } } });

    const update = await run(calendar, ['calendar', 'update', 'ev1', '--calendar', REMINDERS, '--title', 'Mine']);
    const removed = await run(calendar, ['calendar', 'delete', 'ev1', '--calendar', REMINDERS]);

    for (const result of [update, removed]) {
        expect(result.errors).toContain('Event ev1 is organized by ann@example.com');
    }

    expect(writes(calendar)).toEqual([]);
});

test('update turns a timed event all day and back, moves an all-day event keeping its days, and refuses mixed kinds', async () => {
    const event = ownEvent('ev1');
    const calendar = fake({ calendars: { primary: { events: [event] } } });
    const update = (...args: string[]) => run(calendar, ['calendar', 'update', 'ev1', '--no-notify', ...args]);

    const allDay = await update('--start', '2026-12-20', '--end', '2026-12-21');
    const spans = [[event.start, event.end]];
    const moved = await update('--start', '2026-12-27');
    spans.push([event.start, event.end]);
    const lastDay = await update('--end', '2026-12-27');
    spans.push([event.start, event.end]);
    const mixed = await update('--start', '2026-12-27', '--end', '2026-12-27T10:00');
    const duration = await update('--duration', '1h');
    const startOnly = await update('--start', '2026-12-27T10:00');
    const timed = await update('--start', '2026-12-27T10:00Z', '--duration', '1h', '--tz', 'UTC');
    spans.push([event.start, event.end]);

    expect([allDay.errors, moved.errors, lastDay.errors, timed.errors]).toEqual(['', '', '', '']);
    expect(spans).toEqual([
        [{ date: '2026-12-20' }, { date: '2026-12-22' }],
        [{ date: '2026-12-27' }, { date: '2026-12-29' }],
        [{ date: '2026-12-27' }, { date: '2026-12-28' }],
        [
            { dateTime: '2026-12-27T10:00:00.000Z', timeZone: 'UTC' },
            { dateTime: '2026-12-27T11:00:00.000Z', timeZone: 'UTC' },
        ],
    ]);
    expect(allDay.stdout).toContain('when: 2026-12-20 – 2026-12-21 (all day)\n');
    expect(mixed.errors).toContain('--start and --end must both be dates');
    expect(duration.errors).toContain('--duration does not apply to an all-day event');
    expect(startOnly.errors).toContain('Event ev1 is all day: pass --start as a date-time with --end or --duration');
    // Each change cleared the fields of the other kind, which Google would otherwise keep.
    expect(writes(calendar).map(request => request.body)).toContainEqual(
        expect.objectContaining({ start: { date: '2026-12-20', dateTime: null, timeZone: null } }),
    );
});

test('events --query asks Google for the matching events only', async () => {
    const calendar = fake({
        calendars: {
            [REMINDERS]: {
                events: [
                    {
                        id: 'ev1',
                        summary: 'Car inspection',
                        start: { date: '2026-12-20' },
                        end: { date: '2026-12-21' },
                    },
                    { id: 'ev2', summary: 'Dentist', start: { date: '2026-12-20' }, end: { date: '2026-12-21' } },
                ],
            },
        },
    });

    const result = await run(calendar, [
        'calendar',
        'events',
        '--calendar',
        REMINDERS,
        '--from',
        '2026-12-20',
        '--to',
        '2026-12-20',
        '--query',
        'inspection',
        '--tz',
        'UTC',
    ]);

    expect(result.errors).toBe('');
    expect(calendar.requests.at(-1)?.query.get('q')).toBe('inspection');
    expect(result.stdout).toContain('title: Car inspection\n');
    expect(result.stdout).not.toContain('Dentist');
});

test('a journal that fails after the write fails the command, printing the write and the entry not recorded', async () => {
    const calendars: Record<string, FakeCalendar> = {};
    const calendar = fake({ calendars });

    const result = await run(
        calendar,
        ['calendar', 'create', '--title', 'Sync', '--start', '2026-12-20', '--calendar', REMINDERS],
        undefined,
        memoryJournal([], 'disk full'),
    );

    const [event] = calendars[REMINDERS]?.events ?? [];
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toStartWith('Created:\n');
    expect(result.errors).toContain(
        `The create of event ${event?.id} was made in Google Calendar, but recording it in the journal failed (disk full).`,
    );
    expect(result.errors).toContain(`"calendarId":"${REMINDERS}"`);
});

test('the file journal appends one JSON line per write', async () => {
    const path = join(tmpdir(), `gcal-journal-${crypto.randomUUID()}`, 'journal.jsonl');
    const calendar = fake({ calendars: {} });
    const journal = defineCalendarFileJournal({ path });

    try {
        for (const title of ['One', 'Two']) {
            const result = await run(
                calendar,
                ['calendar', 'create', '--title', title, '--start', '2026-12-20'],
                undefined,
                journal,
            );
            expect(result.errors).toBe('');
        }

        const lines = (await readFile(path, 'utf8')).trimEnd().split('\n');
        const entries = lines.map(line => JSON.parse(line) as CalendarJournalEntry);
        expect(entries.map(entry => [entry.command, entry.after?.summary])).toEqual([
            ['create', 'One'],
            ['create', 'Two'],
        ]);
    } finally {
        await rm(join(path, '..'), { recursive: true, force: true });
    }
});

function fake(options: Omit<FakeCalendarOptions, 'email'>) {
    const calendar = startFakeCalendar({ email: EMAIL, ...options });
    fakes.push(calendar);
    return calendar;
}

/**
 * Runs the commands; with `people`, a people list kept in that array, which `timezone` updates in place;
 * with `journal`, that journal.
 */
function run(
    calendar: ReturnType<typeof startFakeCalendar>,
    args: string[],
    people?: CalendarPerson[],
    journal?: Injectable<CalendarJournal>,
) {
    const store = createMemoryStore({ id: 'only', data: { ...CLIENT_KEYS, [TOKENS.name]: tokensValue(EMAIL) } });
    const commands = defineCalendarCommands({
        auth: testAuthOptions({ store: store.store, tokens: TOKENS, accounts: ['*@example.com'] }),
        people: people && peopleService(people),
        journal,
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

/** A journal keeping its entries in that array; with `failure`, refusing every entry with it. */
function memoryJournal(entries: CalendarJournalEntry[], failure?: string) {
    return defineService<CalendarJournal>({
        name: 'TestCalendarJournal',
        setup: () => ({
            record(entry) {
                if (failure) {
                    return Promise.reject(new Error(failure));
                }

                entries.push(entry);
                return Promise.resolve();
            },
        }),
    });
}

const SERIES = 'weekly1';
const OCCURRENCE = 'weekly1_20261215T090000Z';

/** A half-hour event the account organizes, with two attendees who answered. */
function ownEvent(id: string): calendar_v3.Schema$Event {
    return {
        id,
        status: 'confirmed',
        summary: 'Sync',
        start: { dateTime: '2026-12-15T09:00:00.000Z', timeZone: 'UTC' },
        end: { dateTime: '2026-12-15T09:30:00.000Z', timeZone: 'UTC' },
        organizer: { email: EMAIL, self: true },
        attendees: [
            { email: EMAIL, self: true, responseStatus: 'accepted' },
            { email: 'ann@example.com', responseStatus: 'accepted' },
            { email: 'bob@example.com', responseStatus: 'declined' },
        ],
        htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    };
}

/**
 * A weekly hour at 10:00 Warsaw time from a summer Tuesday, and its winter occurrence of 2026-12-15, moved
 * alone to 14:00.
 */
function weeklySeries(): calendar_v3.Schema$Event[] {
    const organizer = { email: EMAIL, self: true };
    return [
        {
            id: SERIES,
            status: 'confirmed',
            summary: 'Weekly',
            start: { dateTime: '2026-10-20T08:00:00Z', timeZone: WARSAW },
            end: { dateTime: '2026-10-20T09:00:00Z', timeZone: WARSAW },
            recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU'],
            organizer,
        },
        {
            id: OCCURRENCE,
            status: 'confirmed',
            summary: 'Weekly',
            recurringEventId: SERIES,
            originalStartTime: { dateTime: '2026-12-15T09:00:00Z', timeZone: WARSAW },
            start: { dateTime: '2026-12-15T13:00:00Z', timeZone: WARSAW },
            end: { dateTime: '2026-12-15T14:00:00Z', timeZone: WARSAW },
            organizer,
        },
    ];
}

/** The requests that changed an event. */
function writes(calendar: ReturnType<typeof startFakeCalendar>) {
    return calendar.requests.filter(request => request.method === 'PATCH' || request.method === 'DELETE');
}
