import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** A source file of a package and its text. */
export interface PackageSource {
    /** Path relative to the directory read, with `/` separators. */
    file: string;
    text: string;
}

/**
 * Every `.ts` file under a directory but tests (`*.test.ts`) and their `__fixtures__` (which name what
 * the tests catch), sorted: what a test scanning a package for forbidden API calls reads.
 * @util
 *
 * @example
 * ```typescript
 * const sources = await readPackageSources(import.meta.dir);
 * const found = sources.filter(({ text }) => text.includes('messages.delete'));
 * ```
 */
export async function readPackageSources(dir: string): Promise<PackageSource[]> {
    const files = await fs.readdir(dir, { recursive: true });
    const sources = files
        .map(file => file.split(path.sep).join('/'))
        .filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('__fixtures__'))
        .toSorted();

    return await Promise.all(
        sources.map(async file => ({ file, text: await fs.readFile(path.join(dir, file), 'utf8') })),
    );
}
