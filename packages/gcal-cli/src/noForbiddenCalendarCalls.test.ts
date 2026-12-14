import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The `calendar.events` scope allows creating, changing and deleting events; only the code keeps the
// commands from it. Comments count too: a mention is either a call or an invitation to write one.
// `.acl.` is any call of the sharing resource, `calendarList.` the account's list of calendars.
const FORBIDDEN = [
    'events.update',
    'events.patch',
    'events.delete',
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

test('no Calendar source changes or deletes an event, or touches a calendar or its sharing', async () => {
    const texts = await readPackageSources(import.meta.dir);
    const sources = texts.map(({ file }) => file);

    const found = texts.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources).toContain('readBusyTimes.ts');
    expect(found).toEqual([]);
});

// Creating an event sends invitations: only the command that does it after the person agreed, with an
// id derived from the request so that a retry never invites twice.
test('events.insert is called only from the create command', async () => {
    const sources = await readPackageSources(import.meta.dir);

    const callers = sources.filter(({ text }) => text.includes('events.insert')).map(({ file }) => file);
    expect(callers).toEqual(['defineCalendarCreateCommand.ts']);
});
