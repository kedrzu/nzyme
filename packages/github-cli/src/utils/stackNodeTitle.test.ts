import { describe, expect, it } from 'bun:test';

import { assertValidNodeTitle, readNodeTitle } from './stackNodeTitle.js';

describe('readNodeTitle', () => {
    it('reads the node title after the project', () => {
        expect(readNodeTitle('[ABC-1] Fix login (v2) [Web] — Schema')).toBe('Schema');
    });

    it('reads the last part when the task title itself contains the separator', () => {
        expect(readNodeTitle('[ABC-1] Login — the redirect [Web] — Schema')).toBe('Schema');
    });

    it('returns undefined for a title without a node', () => {
        expect(readNodeTitle('[ABC-1] Fix login [Web]')).toBeUndefined();
        expect(readNodeTitle('[ABC-1] Fix login [Web] — ')).toBeUndefined();
    });
});

describe('assertValidNodeTitle', () => {
    it('accepts a one-line title', () => {
        expect(() => assertValidNodeTitle('Patient list schema')).not.toThrow();
    });

    it('refuses a blank, multi-line or separator-carrying title', () => {
        expect(() => assertValidNodeTitle('  ')).toThrow('blank');
        expect(() => assertValidNodeTitle('Schema\nand UI')).toThrow('one line');
        expect(() => assertValidNodeTitle('Schema — UI')).toThrow('must not contain');
    });
});
