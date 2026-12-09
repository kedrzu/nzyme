import { expect, test } from 'bun:test';

import { dropImageAssets } from './dropImageAssets.js';
import type { ManifestAssets } from './dropImageAssets.js';

test('drops every raster image from each chunk and keeps the other assets and chunks', () => {
    const manifest: ManifestAssets = {
        'pages/index.vue': {
            assets: [
                'hero-640.A1.avif',
                'hero-640.B2.webp',
                'hero-640.C3.jpg',
                'logo.D4.PNG',
                'anim.E5.gif',
                'font.F6.woff2',
            ],
        },
        'entry.js': { assets: ['icon.G7.svg', 'photo.H8.jpeg'] },
        'empty.js': {},
    };

    dropImageAssets(manifest);

    const expected: ManifestAssets = {
        'pages/index.vue': { assets: ['font.F6.woff2'] },
        'entry.js': { assets: ['icon.G7.svg'] },
        'empty.js': {},
    };
    expect(manifest).toEqual(expected);
});
