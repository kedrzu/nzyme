import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The `calendar.events` scope allows every change to events; only the code keeps the commands to the
// writes below. Comments count too: a mention is either a call or an invitation to write one.
// `.acl.` is any call of the sharing resource, `calendarList.` the account's list of calendars.
const FORBIDDEN = [
    'events.update',
    'events.move',
    'events.import',
    'events.quickAdd',
    'events.watch',
    '.acl.',
    'calendars.insert',
    'calendars.update',
    'calendars.patch',
    'calendars.delete',
    'calendars.clear',
    'calendarList.',
];

test('no Calendar source moves, imports or watches events, or touches a calendar or its sharing', async () => {
    const texts = await readPackageSources(import.meta.dir);
    const sources = texts.map(({ file }) => file);

    const found = texts.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources).toContain('readBusyTimes.ts');
    expect(found).toEqual([]);
});

// Every write reaches other people's calendars and inboxes: each is called only from the one command that
// makes it after the person agreed, and that reads the event first.
const WRITES = {
    'events.insert': 'defineCalendarCreateCommand.ts',
    'events.patch': 'defineCalendarUpdateCommand.ts',
    'events.delete': 'defineCalendarDeleteCommand.ts',
};

test('each write to events is called only from its own command', async () => {
    const sources = await readPackageSources(import.meta.dir);

    for (const [write, command] of Object.entries(WRITES)) {
        const callers = sources.filter(({ text }) => text.includes(write)).map(({ file }) => file);
        expect(callers).toEqual([command]);
    }
});
