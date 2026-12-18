import { expect, test } from 'bun:test';

import { compileTranslations } from './compileTranslations.js';
import type { TranslationError } from './types.js';

test.each([
    { key: '$nonBreakingCharacter', value: 'false', message: 'Unrecognized key: "$nonBreakingCharacter"' },
    { key: '$nonBreakingCharacters', value: 'off', message: 'Invalid input: expected boolean, received string' },
])('rejects the setting $key: $value', ({ key, value, message }) => {
    const { errors } = compileTranslations(`hello:\n  en: Hi\n${key}: ${value}\n`);

    const expected: TranslationError[] = [{ key, message, line: 3, column: 0 }];
    expect(errors).toEqual(expected);
});

test('applies a setting wherever it stands in the file', () => {
    const { code } = compileTranslations('hello:\n  en: It is me\n$nonBreakingCharacters: false\n');

    expect(code).toContain('"It is me"');
});
