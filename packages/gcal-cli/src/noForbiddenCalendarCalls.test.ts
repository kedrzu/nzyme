import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { expect, test } from 'bun:test';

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
    const files = await fs.readdir(import.meta.dir, { recursive: true });
    // Tests and their fixtures name the endpoints to catch them.
    const sources = files
        .filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('__fixtures__'))
        .toSorted();
    const texts = await Promise.all(
        sources.map(async file => ({ file, text: await fs.readFile(path.join(import.meta.dir, file), 'utf8') })),
    );

    const found = texts.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    expect(sources).toContain('readBusyTimes.ts');
    expect(found).toEqual([]);
});
