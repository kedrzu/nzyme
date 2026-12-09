import { stat } from 'node:fs/promises';

/**
 * Whether a regular file exists at the path; `false` for a directory, a missing path or one that cannot be read.
 * @util
 */
export async function isFile(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
}
