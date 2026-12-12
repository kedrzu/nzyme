import { expect, test } from 'bun:test';

import { getTrustedClientIp } from './getTrustedClientIp.js';

test('takes the entry the load balancer appended, not the ones the client sent', () => {
    expect(getTrustedClientIp('6.6.6.6, 10.0.0.1,  203.0.113.7 ')).toBe('203.0.113.7');
});

test('takes the last value of a repeated header', () => {
    expect(getTrustedClientIp(['6.6.6.6', '10.0.0.1, 203.0.113.7'])).toBe('203.0.113.7');
});

test('has no address without the header or with an empty last entry', () => {
    expect(getTrustedClientIp(null)).toBeNull();
    expect(getTrustedClientIp(undefined)).toBeNull();
    expect(getTrustedClientIp([])).toBeNull();
    expect(getTrustedClientIp('203.0.113.7, ')).toBeNull();
});
