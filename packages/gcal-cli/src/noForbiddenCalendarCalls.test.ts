import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The `calendar.events` scope allows creating, changing and deleting events; only the code keeps the
// commands from it. Comments count too: a mention is either a call or an invitation to write one.
// `.acl.` is any call of the sharing resource, `calendarList.` the account's list of calendars.
const FORBIDDEN = [
    'events.insert',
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

test('no Calendar source creates, changes or deletes an event, a calendar or its sharing', async () => {
    const texts = await readPackageSources(import.meta.dir);
    const sources = texts.map(({ file }) => file);

    const found = texts.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources).toContain('readBusyTimes.ts');
    expect(found).toEqual([]);
});
