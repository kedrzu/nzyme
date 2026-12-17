import { expect, test } from 'bun:test';

import { compileTranslations } from './compileTranslations.js';
import type { TranslationError } from './types.js';

test.each([
    { yaml: '$settings:\n  tipography: false\n', message: "Unknown setting 'tipography'. Available: typography" },
    { yaml: '$settings:\n  typography: off\n', message: "Setting 'typography' must be true or false" },
])('rejects a setting it cannot apply: $message', ({ yaml, message }) => {
    const { errors } = compileTranslations(yaml);

    const expected: TranslationError[] = [{ key: '$settings', message, line: 2, column: 2 }];
    expect(errors).toEqual(expected);
});

test('applies the settings wherever the key stands in the file', () => {
    const { code } = compileTranslations('hello:\n  en: It is me\n$settings:\n  typography: false\n');

    expect(code).toContain('"It is me"');
});
