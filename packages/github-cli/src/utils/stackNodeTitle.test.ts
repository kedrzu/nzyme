import { expect, test } from 'bun:test';

import { readStackNodeTitle, upsertStackNodeTitle } from './stackNodeTitle.js';
import type { SubmodulePrLink } from './upsertSubmodulePrLinks.js';
import { upsertSubmodulePrLinks } from './upsertSubmodulePrLinks.js';

const header = '# [HLD-613](https://linear.app/healed/issue/HLD-613) Patient list\n';

const nzymePr: SubmodulePrLink = {
    submodule: 'nzyme',
    owner: 'kedrzu',
    repo: 'nzyme',
    number: 217,
    title: 'feat(github-cli): link submodule PRs',
    url: 'https://github.com/kedrzu/nzyme/pull/217',
};

test('appends the block after a blank line and reads the title back', () => {
    const result = upsertStackNodeTitle(header, 'Patient list schema');

    expect(result).toBe(
        `${header}\n` +
            '<!-- stack-node-title-start -->\n' +
            '**Stack node:** Patient list schema\n' +
            '<!-- stack-node-title-end -->',
    );
    expect(readStackNodeTitle(result)).toBe('Patient list schema');
});

test('a null description becomes the block alone; a description without one reads as no title', () => {
    expect(upsertStackNodeTitle(null, 'Schema')?.startsWith('<!-- stack-node-title-start -->')).toBe(true);
    expect(readStackNodeTitle(header)).toBeUndefined();
    expect(readStackNodeTitle(null)).toBeUndefined();
});

test('a new title overwrites the block in place, keeping the text around it byte-for-byte', () => {
    const before = `${header}\r\nWritten by a human.\r\n\r\n`;
    const after = '\r\n\r\nTrailing note';
    const body = `${before}${upsertStackNodeTitle(null, 'Old title')}${after}`;

    const result = upsertStackNodeTitle(body, 'New title');

    expect(result).toBe(
        `${before}<!-- stack-node-title-start -->\n**Stack node:** New title\n<!-- stack-node-title-end -->${after}`,
    );
});

test('the same title again changes nothing, so no update is sent', () => {
    const body = upsertStackNodeTitle(header, 'Schema');

    expect(upsertStackNodeTitle(body, 'Schema')).toBeNull();
});

test('a multi-line title is folded onto the single block line; a blank one is refused', () => {
    expect(readStackNodeTitle(upsertStackNodeTitle(null, '  Schema\nand  seeds '))).toBe('Schema and seeds');
    expect(() => upsertStackNodeTitle(header, '  \n')).toThrow();
});

test('coexists with the submodule PR block, in either order, leaving it untouched', () => {
    const withLinks = upsertSubmodulePrLinks(header, [nzymePr])!;
    const linksBlock = withLinks.slice(header.length + 1);

    const linksFirst = upsertStackNodeTitle(withLinks, 'Schema')!;
    expect(linksFirst.startsWith(withLinks)).toBe(true);
    expect(upsertSubmodulePrLinks(linksFirst, [nzymePr])).toBeNull();
    expect(readStackNodeTitle(upsertStackNodeTitle(linksFirst, 'Renamed'))).toBe('Renamed');
    expect(upsertStackNodeTitle(linksFirst, 'Renamed')).toContain(linksBlock);

    const titleFirst = upsertSubmodulePrLinks(upsertStackNodeTitle(header, 'Schema'), [nzymePr])!;
    const renamed = upsertStackNodeTitle(titleFirst, 'Renamed')!;
    expect(renamed.endsWith(linksBlock)).toBe(true);
    expect(readStackNodeTitle(renamed)).toBe('Renamed');
});

test('mismatched markers refuse rather than rewrite a span that may hold human text', () => {
    const danglingStart = `${header}<!-- stack-node-title-start -->\nrest`;
    const reversed = '<!-- stack-node-title-end -->\ntext\n<!-- stack-node-title-start -->';

    expect(() => upsertStackNodeTitle(danglingStart, 'Schema')).toThrow();
    expect(() => upsertStackNodeTitle(reversed, 'Schema')).toThrow();
    expect(() => readStackNodeTitle(reversed)).toThrow();
});
