import { expect, test } from 'bun:test';

import { uniqueSafeFileName } from './uniqueSafeFileName.js';

const others = [
    { name: 'Screenshot_4.jpg', fallback: 'attachment' },
    { name: 'image.png', fallback: 'attachment' },
];

test('keeps the name when it is unique in the batch', () => {
    expect(uniqueSafeFileName({ name: 'Screenshot_1.jpg', fallback: 'attachment', others, suffix: 'part2' })).toBe(
        'Screenshot_1.jpg',
    );
});

test('disambiguates files sharing a name, so neither overwrites the other', () => {
    expect(uniqueSafeFileName({ name: 'image.png', fallback: 'attachment', others, suffix: 'part4' })).toBe(
        'image-part4.png',
    );
});

// On a case-insensitive disk (macOS's default) the two would be one file, the second overwriting the first.
test('disambiguates names differing only in letter case, keeping each its own case', () => {
    expect(
        uniqueSafeFileName({
            name: 'Report.pdf',
            fallback: 'x',
            others: [{ name: 'report.pdf', fallback: 'y' }],
            suffix: 'F1',
        }),
    ).toBe('Report-F1.pdf');
    expect(
        uniqueSafeFileName({
            name: 'report.pdf',
            fallback: 'y',
            others: [{ name: 'Report.pdf', fallback: 'x' }],
            suffix: 'F2',
        }),
    ).toBe('report-F2.pdf');
});

test('appends the suffix to a name without an extension', () => {
    expect(
        uniqueSafeFileName({
            name: 'README',
            fallback: 'x',
            others: [{ name: 'README', fallback: 'y' }],
            suffix: 'F1',
        }),
    ).toBe('README-F1');
});

test('compares the names made safe, each with its own fallback', () => {
    expect(
        uniqueSafeFileName({
            name: 'a/b.txt',
            fallback: 'x',
            others: [{ name: 'a:b.txt', fallback: 'y' }],
            suffix: 'F1',
        }),
    ).toBe('a_b-F1.txt');
    expect(
        uniqueSafeFileName({ name: 'F2', fallback: 'F1', others: [{ name: '', fallback: 'F2' }], suffix: 'F1' }),
    ).toBe('F2-F1');
});

test('makes the name safe on disk', () => {
    expect(
        uniqueSafeFileName({ name: '2025-FP/I/27707.pdf', fallback: 'attachment', others: [], suffix: 'part2' }),
    ).toBe('2025-FP_I_27707.pdf');
    expect(uniqueSafeFileName({ name: '../../.bashrc', fallback: 'attachment', others: [], suffix: 'part2' })).toBe(
        '__.._.bashrc',
    );
    expect(uniqueSafeFileName({ name: '', fallback: 'attachment', others: [], suffix: 'part2' })).toBe('attachment');
});
