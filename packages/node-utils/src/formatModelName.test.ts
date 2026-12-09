import { expect, test } from 'bun:test';

import { formatModelName } from './formatModelName.js';

test('a Claude model id reads as its family and version', () => {
    expect(formatModelName('claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(formatModelName('claude-sonnet-4-5')).toBe('Claude Sonnet 4.5');
});

test('any other id is shown as given', () => {
    expect(formatModelName('gpt-5.4')).toBe('gpt-5.4');
    expect(formatModelName('claude-opus-5-5-20261201')).toBe('claude-opus-5-5-20261201');
});
