import { afterEach, expect, test } from 'bun:test';

import { parseLocalMinute } from './parseLocalMinute.js';

const zone = process.env.TZ;

afterEach(() => {
    if (zone === undefined) {
        delete process.env.TZ;
    } else {
        process.env.TZ = zone;
    }
});

test('a time the clock skips at a daylight-saving change is the moment just after the jump', () => {
    process.env.TZ = 'Europe/Warsaw';
    expect(parseLocalMinute('2026-03-29 02:30')).toEqual(new Date('2026-03-29T01:30:00Z'));

    // Santiago switches to summer time at midnight, so the day has no 00:00.
    process.env.TZ = 'America/Santiago';
    expect(parseLocalMinute('2026-09-06')).toEqual(new Date('2026-09-06T04:00:00Z'));
});

test('a day or time that does not exist on the calendar is not a time', () => {
    expect(parseLocalMinute('2026-02-30')).toBeNull();
    expect(parseLocalMinute('2026-13-01')).toBeNull();
    expect(parseLocalMinute('2026-03-01 24:00')).toBeNull();
    expect(parseLocalMinute('2026-03-01 12:60')).toBeNull();
    expect(parseLocalMinute('2026-03-01T12:00')).toBeNull();
});
