import { expect, test } from 'bun:test';

import type { CalendarPerson } from './CalendarPeople.js';
import { parseCalendarPerson } from './CalendarPeople.js';

const VALID = {
    email: 'Ann@Example.com',
    privateCalendars: ['ann.family@gmail.com'],
    workingHours: {
        mon: [
            ['09:00', '12:00'],
            ['13:00', '24:00'],
        ],
    },
    timeZone: 'europe/warsaw',
    name: 'Ann',
};

test('a stored person comes back with a lower-case email, the canonical zone and only known fields', () => {
    const expected: CalendarPerson = {
        email: 'ann@example.com',
        privateCalendars: ['ann.family@gmail.com'],
        workingHours: {
            mon: [
                ['09:00', '12:00'],
                ['13:00', '24:00'],
            ],
        },
        timeZone: 'Europe/Warsaw',
    };

    expect(parseCalendarPerson(VALID, 'people/ann.json')).toEqual(expected);
});

test.each([
    [{ ...VALID, privateCalendars: undefined }, 'privateCalendars'],
    [{ ...VALID, workingHours: { monday: [['09:00', '17:00']] } }, 'workingHours.monday'],
    [{ ...VALID, workingHours: { mon: [['17:00', '09:00']] } }, 'workingHours.mon[0]'],
    [{ ...VALID, workingHours: { mon: [['9:00', '17:00']] } }, 'workingHours.mon[0]'],
    [{ ...VALID, timeZone: 'CET+1' }, 'timeZone'],
])('a bad field is named with the source: %#', (value, field) => {
    expect(() => parseCalendarPerson(value, 'people/ann.json')).toThrow(`in people/ann.json: ${field}`);
});
