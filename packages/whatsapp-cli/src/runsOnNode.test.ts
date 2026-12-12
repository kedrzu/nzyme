import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

// The binary runs under `npx`, on Node, so the code it ships may use no Bun API: a `Bun.*` call or a `bun:` import
// works in this repo's Bun-run tests and breaks only for the user. Tests and fixtures run on Bun and are exempt.
test('the shipped code uses no Bun API', () => {
    const offenders: string[] = [];
    for (const file of readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' })) {
        if (!file.endsWith('.ts') || file.endsWith('.test.ts') || file.startsWith('__fixtures__')) {
            continue;
        }

        const source = readFileSync(join(import.meta.dir, file), 'utf8');
        if (/\bBun\.|from 'bun[:']|import\('bun/.test(source)) {
            offenders.push(file);
        }
    }

    expect(offenders).toEqual([]);
});
