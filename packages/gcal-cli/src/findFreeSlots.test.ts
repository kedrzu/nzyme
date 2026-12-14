import { expect, test } from 'bun:test';

import type { WorkingHours } from './CalendarPeople.js';
import type { FreeSlotAttendee } from './findFreeSlots.js';
import { findFreeSlots } from './findFreeSlots.js';
import type { TimeInterval } from './intervals.js';
import { wallTimeAt } from './utils/wallTimeAt.js';

const WARSAW = 'Europe/Warsaw';
const NEW_YORK = 'America/New_York';
const HOUR = 3_600_000;
const NINE_TO_FIVE: WorkingHours = {
    mon: [['09:00', '17:00']],
    tue: [['09:00', '17:00']],
    wed: [['09:00', '17:00']],
    thu: [['09:00', '17:00']],
    fri: [['09:00', '17:00']],
};

// 2027: the US starts daylight time on Sunday 14 March, the EU on Sunday 28 March. Each range runs
// from a Friday across one switch to the Monday after, so one search sees both offsets.
test.each<DstCase>([
    {
        from: '2027-03-12',
        to: '2027-03-16',
        hoursApart: [6, 5],
        expected: ['2027-03-12T14:00', '2027-03-12T15:00', '2027-03-15T13:00', '2027-03-15T14:00', '2027-03-15T15:00'],
    },
    {
        from: '2027-03-26',
        to: '2027-03-30',
        hoursApart: [5, 6],
        expected: ['2027-03-26T13:00', '2027-03-26T14:00', '2027-03-26T15:00', '2027-03-29T13:00', '2027-03-29T14:00'],
    },
])(
    "a 9–17 day in Warsaw and in New York overlap on each one's current clock, $from to $to",
    ({ from, to, hoursApart, expected }) => {
        const range = { start: Date.parse(`${from}T00:00:00Z`), end: Date.parse(`${to}T00:00:00Z`) };
        // The offsets the case rests on, so a changed time zone database fails here, not in the slots.
        expect(
            [range.start, range.end].map(at => (offsetMinutes(at, WARSAW) - offsetMinutes(at, NEW_YORK)) / 60),
        ).toEqual(hoursApart);

        const slots = findFreeSlots({
            attendees: [
                { unavailable: [], hours: { workingHours: NINE_TO_FIVE, timeZone: WARSAW } },
                { unavailable: [], hours: { workingHours: NINE_TO_FIVE, timeZone: NEW_YORK } },
            ],
            range,
            durationMs: HOUR,
            stepMs: HOUR,
            limit: 20,
        });

        expect(slots.map(slot => iso(slot))).toEqual(expected.map(time => `${time}Z`));
    },
);

test('a slot overlapping a busy or away interval of anyone is skipped, one touching it is not', () => {
    const attendees: FreeSlotAttendee[] = [
        // No hours: any time of day suits them.
        { unavailable: [{ start: onMarch15('10:00'), end: onMarch15('10:30') }] },
        { unavailable: [{ start: onMarch15('11:15'), end: onMarch15('11:20') }] },
    ];

    const slots = findFreeSlots({
        attendees,
        range: { start: onMarch15('09:30'), end: onMarch15('12:30') },
        durationMs: HOUR / 2,
        stepMs: HOUR / 4,
        limit: 4,
    });

    expect(slots.map(slot => utcTime(slot.start))).toEqual(['09:30', '10:30', '10:45', '11:30']);
});

test('working hours split by a break, and on the weekend, are honoured on the attendee clock', () => {
    const hours: WorkingHours = {
        fri: [
            ['09:00', '12:00'],
            ['13:00', '14:00'],
        ],
        sat: [['10:00', '11:00']],
    };
    // Friday 19 March 2027, Warsaw at UTC+1.
    const slots = findFreeSlots({
        attendees: [{ unavailable: [], hours: { workingHours: hours, timeZone: WARSAW } }],
        range: { start: Date.parse('2027-03-19T00:00:00Z'), end: Date.parse('2027-03-21T00:00:00Z') },
        durationMs: HOUR,
        stepMs: HOUR / 2,
        limit: 10,
    });

    expect(slots.map(slot => iso(slot))).toEqual([
        '2027-03-19T08:00Z',
        '2027-03-19T08:30Z',
        '2027-03-19T09:00Z',
        '2027-03-19T09:30Z',
        '2027-03-19T10:00Z',
        '2027-03-19T12:00Z',
        '2027-03-20T09:00Z',
    ]);
});

/** A search across a DST switch, and the slots it must find. */
interface DstCase {
    from: string;
    to: string;
    /** How far Warsaw is ahead of New York at `from` and at `to`. */
    hoursApart: number[];
    /** Slot starts, UTC. */
    expected: string[];
}

/** The zone's offset from UTC at an instant, in minutes. */
function offsetMinutes(epochMs: number, timeZone: string) {
    const wall = wallTimeAt(epochMs, timeZone);
    return (Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - epochMs) / 60_000;
}

function onMarch15(time: string) {
    return Date.parse(`2027-03-15T${time}:00Z`);
}

function utcTime(epochMs: number) {
    return new Date(epochMs).toISOString().slice(11, 16);
}

function iso(slot: TimeInterval) {
    return `${new Date(slot.start).toISOString().slice(0, 16)}Z`;
}
