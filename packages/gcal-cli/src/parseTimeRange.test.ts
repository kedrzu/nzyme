import { expect, test } from 'bun:test';

import { parseTimeRange } from './parseTimeRange.js';
import type { TimeInterval } from './TimeInterval.js';
import { parseTimeZone } from './utils/parseTimeZone.js';

const WARSAW = 'Europe/Warsaw';

test('the default range starts at midnight on the zone clock and stays on it across a DST change', () => {
    // 2026-10-23 12:00 in Warsaw (CEST, UTC+2); the clocks go back on 25 October.
    const now = Date.parse('2026-10-23T10:00:00Z');

    const range = parseTimeRange({ from: undefined, to: undefined, timeZone: WARSAW, now });

    expect(iso(range)).toEqual({ start: '2026-10-22T22:00:00.000Z', end: '2026-10-29T23:00:00.000Z' });
});

test('a date as --to is included whole, a date-time with an offset is taken as given', () => {
    const range = parseTimeRange({ from: '2026-12-15T09:30+05:00', to: '2026-12-15', timeZone: WARSAW, now: 0 });

    expect(iso(range)).toEqual({ start: '2026-12-15T04:30:00.000Z', end: '2026-12-15T23:00:00.000Z' });
});

test('a date-time without an offset is read in the zone', () => {
    const range = parseTimeRange({ from: '2026-07-01T09:00', to: '2026-07-01T17:00', timeZone: WARSAW, now: 0 });

    expect(iso(range)).toEqual({ start: '2026-07-01T07:00:00.000Z', end: '2026-07-01T15:00:00.000Z' });
});

test.each([['2026-02-30'], ['2026-12-15T25:00'], ['15.12.2026']])('--from %p is refused', from => {
    expect(() => parseTimeRange({ from, to: undefined, timeZone: WARSAW, now: 0 })).toThrow('--from');
});

test('a range ending before it starts is refused', () => {
    expect(() =>
        parseTimeRange({ from: '2026-12-15T12:00', to: '2026-12-15T09:00', timeZone: WARSAW, now: 0 }),
    ).toThrow('--to must be after --from');
});

test('an unknown time zone is refused', () => {
    expect(() => parseTimeZone('Mars/Olympus')).toThrow('--tz');
});

function iso(range: TimeInterval) {
    return { start: new Date(range.start).toISOString(), end: new Date(range.end).toISOString() };
}
