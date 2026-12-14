import { expect, test } from 'bun:test';

import { toGmailMessageSummary } from './GmailMessageSummary.js';
import { parseMailAddresses } from './utils/parseMailAddresses.js';

test('a summary names the labels, parses the addresses and reads the time Gmail received it', () => {
    const summary = toGmailMessageSummary(
        {
            id: 'm1',
            threadId: 't1',
            labelIds: ['INBOX', 'Label_9', 'Label_gone'],
            internalDate: String(Date.UTC(2026, 11, 1, 9)),
            payload: {
                headers: [
                    { name: 'From', value: 'Anna Kowalska <anna@example.com>' },
                    { name: 'to', value: '"Doe, John" <john@x.test>, me@example.com' },
                    { name: 'Subject', value: 'Weekly digest' },
                ],
            },
        },
        new Map([
            ['INBOX', 'INBOX'],
            ['Label_9', 'AI/Skip'],
        ]),
    );

    expect(summary).toEqual({
        id: 'm1',
        threadId: 't1',
        from: { name: 'Anna Kowalska', address: 'anna@example.com' },
        to: [
            { name: 'Doe, John', address: 'john@x.test' },
            { name: null, address: 'me@example.com' },
        ],
        subject: 'Weekly digest',
        labels: ['INBOX', 'AI/Skip', 'Label_gone'],
        receivedAt: new Date(Date.UTC(2026, 11, 1, 9)),
    });
});

test('a message without headers has an empty sender, no recipients and an empty subject', () => {
    const summary = toGmailMessageSummary({ id: 'm1', threadId: 't1', internalDate: '0' }, new Map());

    expect([summary.from, summary.to, summary.subject, summary.labels]).toEqual([
        { name: null, address: '' },
        [],
        '',
        [],
    ]);
});

test.each([
    ['', []],
    ['anna@x.test', [{ name: null, address: 'anna@x.test' }]],
    ['<anna@x.test>', [{ name: null, address: 'anna@x.test' }]],
    [
        '"Anna" <anna@x.test>,  Bob <bob@x.test> ,',
        [
            { name: 'Anna', address: 'anna@x.test' },
            { name: 'Bob', address: 'bob@x.test' },
        ],
    ],
])('parseMailAddresses(%p)', (header, expected) => {
    expect(parseMailAddresses(header)).toEqual(expected);
});
