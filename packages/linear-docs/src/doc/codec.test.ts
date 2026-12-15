import { expect, test } from 'bun:test';

import { parseDocFile, serializeDocFile } from './codec.js';
import type { DocFile } from './codec.js';

const FILE = `---
linear: 7f3c1b2e-0000-4000-8000-000000000001
status: draft
---
# Zażółć gęślą jaźń

Pierwszy akapit.

Drugi akapit.
`;

test('frontmatter never appears in the text sent to Linear: the body starts after the title and holds no --- block', () => {
    const { doc, issues } = parseDocFile(FILE, 'zazolc.md');

    expect(issues).toEqual([]);
    expect(doc.title).toBe('Zażółć gęślą jaźń');
    expect(doc.text).toBe('Pierwszy akapit.\n\nDrugi akapit.\n');
    expect(doc.text).not.toContain('linear:');
    expect(doc.text).not.toContain('---');
    expect(doc.id).toBe('7f3c1b2e-0000-4000-8000-000000000001');
    expect(doc.extra).toEqual({ status: 'draft' });
});

test('a file the sync wrote reads back to the same document and serialises to the same bytes', () => {
    const docs: DocFile[] = [
        {
            id: 'abc',
            title: 'Tytuł: "z" # znakami',
            text: 'a\n\n\nb',
            extra: {},
        },
        { id: 'abc', title: 'T', text: '', extra: { tags: ['a', 'b'], owner: { name: 'Ola' }, n: 3 } },
        { title: 'Nowy', text: '\n\nzaczyna się pustą linią\n', extra: {} },
        { id: '12345', title: '  spacje  ', text: 'x', extra: {} },
        {
            id: 'abc',
            title: 'Z kodem',
            text: '```\n---\n# nie tytuł\n```\n',
            extra: { shared: ['Ania, Kowalska', 'true', 'x: y'] },
        },
    ];

    for (const doc of docs) {
        const written = serializeDocFile(doc);
        const { doc: read, issues } = parseDocFile(written, 'x.md');
        expect(issues).toEqual([]);
        expect(read).toEqual(doc);
        expect(serializeDocFile(read)).toBe(written);
    }
});

test('the documented file format is what gets written', () => {
    const { doc } = parseDocFile(FILE, 'x.md');
    expect(serializeDocFile(doc)).toBe(FILE);
});

test('a brand-new file without frontmatter has no id and no other keys, and none is written for it', () => {
    const { doc, issues } = parseDocFile('# Nowa notatka\n\ntreść\n', 'nowa.md');

    expect(issues).toEqual([]);
    expect(doc).toEqual({ id: undefined, title: 'Nowa notatka', text: 'treść\n', extra: {} });
    expect(serializeDocFile(doc)).toBe('# Nowa notatka\n\ntreść\n');
});

test('a missing # line is reported and the title comes from the file name, with the body untouched', () => {
    const { doc, issues } = parseDocFile('Tylko treść.\n\n## Podtytuł\n', 'oferta-dla-kliniki.md');

    expect(issues.map(issue => issue.kind)).toEqual(['missing-title']);
    expect(doc.title).toBe('oferta dla kliniki');
    expect(doc.text).toBe('Tylko treść.\n\n## Podtytuł\n');
});

test('invalid frontmatter is reported and the body still comes back intact, never dropped with it', () => {
    const cases = [
        '---\nlinear: [unclosed\n---\n# T\n\nbody\n',
        '---\nlinear: [1, 2]\n---\n# T\n\nbody\n',
        '---\n- a\n- b\n---\n# T\n\nbody\n',
        '---\nlinear: abc\n# T\n\nbody\n',
    ];

    for (const file of cases) {
        const { doc, issues } = parseDocFile(file, 'x.md');
        expect(issues.map(issue => issue.kind)).toContain('invalid-frontmatter');
        expect(doc.extra).toEqual({});
        if (file.includes('---\n# T')) {
            expect(doc.title).toBe('T');
            expect(doc.text).toBe('body\n');
        } else {
            expect(doc.text).toContain('body');
        }
    }
});

test('an `outline:` id kept from the Outline sync is a local key: kept in the file, never read as the Linear id', () => {
    const file = '---\nlinear: abc\noutline: 3f2c9a4e\n---\n# T\n\nbody\n';
    const { doc, issues } = parseDocFile(file, 'x.md');

    expect(issues).toEqual([]);
    expect(doc.id).toBe('abc');
    expect(doc.extra).toEqual({ outline: '3f2c9a4e' });
    expect(serializeDocFile(doc)).toBe(file);
    expect(parseDocFile('---\noutline: 3f2c9a4e\n---\n# T\n', 'x.md').doc.id).toBeUndefined();
});
