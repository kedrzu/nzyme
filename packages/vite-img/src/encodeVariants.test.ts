import { expect, test } from 'bun:test';

import { resolveEncodings } from './encodeVariants.js';

test('without a quality the settings equal the defaults key for key, so existing cache keys stay valid', () => {
    // The literal is the settings every cache entry was keyed with before the option existed.
    const before = JSON.stringify({
        avif: { quality: 50, effort: 4 },
        webp: { quality: 75 },
        jpeg: { quality: 80, mozjpeg: true },
        png: { compressionLevel: 9 },
    });

    expect(JSON.stringify(resolveEncodings())).toBe(before);
    expect(JSON.stringify(resolveEncodings({ avif: undefined }))).toBe(before);
});

test('a quality replaces only its own format', () => {
    const encodings = resolveEncodings({ webp: 70 });

    expect(encodings.webp).toEqual({ quality: 70 });
    expect(encodings.avif).toEqual({ quality: 50, effort: 4 });
    expect(encodings.jpeg).toEqual({ quality: 80, mozjpeg: true });
});
