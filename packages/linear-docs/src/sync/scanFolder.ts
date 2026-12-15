import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

import { parseDocFile } from '../doc/codec.js';
import { INDEX_FILE } from '../layout/computeLayout.js';
import { contentHash } from '../state/contentHash.js';
import { readFileIfExists } from '../utils/readFileIfExists.js';

/** A Markdown file found in the documents folder. */
export interface LocalFile {
    /** Relative to the documents folder. */
    path: string;
    content: string;
    hash: string;
    /** The `linear:` id, or one read from frontmatter too broken to parse. */
    id?: string;
    /** The frontmatter is not valid: nothing is sent from the file. */
    invalid: boolean;
}

/** A `linear:` line, read from a frontmatter block too broken to parse, so the file is still known as its record's. */
const BROKEN_FRONTMATTER_ID = /^linear:\s*["']?([\w-]+)/m;

/**
 * Every `.md` file in the documents folder but the generated index, sorted by path; none when the folder is missing.
 */
export async function scanFolder(documentsDir: string): Promise<LocalFile[]> {
    let entries: string[];
    try {
        entries = await readdir(documentsDir, { recursive: true });
    } catch (error) {
        if (isErrorCode(error, 'ENOENT')) {
            return [];
        }
        throw error;
    }
    const files: LocalFile[] = [];
    for (const path of entries.toSorted()) {
        if (!path.endsWith('.md') || path === INDEX_FILE || path.split('/').some(part => part.startsWith('.'))) {
            continue;
        }
        const bytes = await readFileIfExists(join(documentsDir, path)).catch(() => null);
        if (bytes == null) {
            continue;
        }
        const content = bytes.toString('utf8');
        const { doc, issues } = parseDocFile(content, basename(path));
        const invalid = issues.some(issue => issue.kind === 'invalid-frontmatter');
        files.push({
            path,
            content,
            hash: contentHash(bytes),
            id: invalid ? BROKEN_FRONTMATTER_ID.exec(content)?.[1] : doc.id,
            invalid,
        });
    }
    return files;
}
