import { open } from 'node:fs/promises';

/** How much of the file is read per step back from its end. */
const CHUNK_SIZE = 64 * 1024;

const NEWLINE = 0x0a;

/**
 * Finds the last line of a JSON Lines file that `select` picks, reading the file backwards from its end
 * in chunks, so a match near the end of a large log costs one small read rather than the whole file.
 * Lines that are not valid JSON are skipped. Throws when the file cannot be read.
 * @util
 */
export async function findLastJsonLine<T>(
    path: string,
    select: (value: unknown) => T | undefined,
): Promise<T | undefined> {
    const file = await open(path, 'r');
    try {
        const { size } = await file.stat();
        let position = size;
        // The bytes of a line whose start lies in a chunk not read yet.
        let carry = Buffer.alloc(0);

        while (position > 0) {
            const start = Math.max(0, position - CHUNK_SIZE);
            const chunk = Buffer.alloc(position - start);
            await file.read(chunk, 0, chunk.length, start);
            position = start;

            const buffer = Buffer.concat([chunk, carry]);
            // A newline byte never occurs inside a multi-byte UTF-8 character, so splitting on it is safe.
            let end = buffer.length;
            let newline = buffer.lastIndexOf(NEWLINE, end - 1);
            while (newline >= 0) {
                const found = selectLine(buffer.subarray(newline + 1, end), select);
                if (found !== undefined) {
                    return found;
                }
                end = newline;
                // A negative offset would search from the end again.
                newline = end > 0 ? buffer.lastIndexOf(NEWLINE, end - 1) : -1;
            }
            carry = buffer.subarray(0, end);
        }

        return selectLine(carry, select);
    } finally {
        await file.close();
    }
}

function selectLine<T>(line: Buffer, select: (value: unknown) => T | undefined): T | undefined {
    const text = line.toString('utf8').trim();
    if (text === '') {
        return undefined;
    }
    try {
        return select(JSON.parse(text));
    } catch {
        return undefined;
    }
}
