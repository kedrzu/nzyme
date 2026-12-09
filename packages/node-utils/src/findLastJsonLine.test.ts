import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { findLastJsonLine } from './findLastJsonLine.js';

let dir = '';

beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'find-last-json-line-'));
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

function selectName(value: unknown): string | undefined {
    if (value == null || typeof value !== 'object' || !('name' in value)) {
        return undefined;
    }
    return typeof value.name === 'string' ? value.name : undefined;
}

async function writeLines(name: string, lines: string[]): Promise<string> {
    const path = join(dir, name);
    await writeFile(path, lines.join('\n'));
    return path;
}

test('the last line the selector picks wins; later lines it skips and invalid JSON are passed over', async () => {
    const path = await writeLines('lines.jsonl', [
        '{"name":"first"}',
        '{"name":"last"}',
        '{"other":1}',
        'not json',
        '',
    ]);

    expect(await findLastJsonLine(path, selectName)).toBe('last');
});

test('the very first line of the file is found, and a file with no match gives undefined', async () => {
    const first = await writeLines('first.jsonl', ['{"name":"only"}', '{"other":1}']);
    const none = await writeLines('none.jsonl', ['{"other":1}', '{"other":2}']);

    expect(await findLastJsonLine(first, selectName)).toBe('only');
    expect(await findLastJsonLine(none, selectName)).toBeUndefined();
});

test('lines longer than one read, with multi-byte characters across the read boundaries, are whole', async () => {
    // Far longer than the 64 KiB read, so both lines straddle several reads.
    const long = '🤖ż'.repeat(50_000);
    const path = await writeLines('long.jsonl', [
        JSON.stringify({ name: `match ${long}` }),
        JSON.stringify({ other: long }),
    ]);

    expect(await findLastJsonLine(path, selectName)).toBe(`match ${long}`);
});

test('a file that cannot be read throws', async () => {
    await expect(findLastJsonLine(join(dir, 'missing.jsonl'), selectName)).rejects.toThrow();
});
