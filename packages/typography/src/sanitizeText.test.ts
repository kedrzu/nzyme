import { describe, expect, it } from 'bun:test';

import { sanitizeText } from './sanitizeText.js';

const NBSP = '\u00a0';
const NB_HYPHEN = '‑';

describe('sanitizeText', () => {
    it('sanitizes text without spaces', () => {
        expect(sanitizeText('Strużańska_2B')).toBe(`Strużańska${NBSP}2B`);
    });

    it('replaces every underscore in a chain', () => {
        expect(sanitizeText('see a_b_c here')).toBe(`see a${NBSP}b${NBSP}c here`);
    });

    it('replaces every hyphen in a chain', () => {
        expect(sanitizeText('see a-b-c here')).toBe(`see a${NB_HYPHEN}b${NB_HYPHEN}c here`);
    });
});
