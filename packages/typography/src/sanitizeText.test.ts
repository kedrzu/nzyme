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

    it.each([
        ['a URL with a scheme', 'https://lab-portal.example.com/result_2345-7'],
        ['a domain with a path', 'healed.care/privacy-choices'],
        ['a bare domain', 'my-clinic.example.com'],
        ['an e-mail', 'jan_kowalski@clinic-mail.com'],
        ['a code of digits joined by hyphens', '2345-7'],
        ['a code of digits joined by underscores', '2024_01_31'],
    ])('leaves %s untouched', (_kind, token) => {
        expect(sanitizeText(token)).toBe(token);
    });

    it('leaves an address inside a sentence untouched and sanitizes the prose around it', () => {
        expect(sanitizeText('Opt out at healed.care/privacy-choices, a well-known page.')).toBe(
            `Opt out at healed.care/privacy-choices, a${NBSP}well${NB_HYPHEN}known page.`,
        );
    });

    it('leaves a code in brackets untouched', () => {
        expect(sanitizeText('Result (code 2345-7) is ready')).toBe(`Result (code 2345-7) is${NBSP}ready`);
    });
});
