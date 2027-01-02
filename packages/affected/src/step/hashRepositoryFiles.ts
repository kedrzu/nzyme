import { createHash } from 'node:crypto';
import { lstat, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';

import { GitRepository } from '@nzyme/project-utils/git/GitRepository.js';
import { isErrorCode } from '@nzyme/utils/isErrorCode.js';

/** Mode git records for a gitlink. */
const GITLINK_MODE = '160000';

/**
 * The files of a repository as they are on the disk, each with its git mode and blob hash: tracked and
 * untracked, without what git ignores, and with those of every checked-out submodule (and of an untracked
 * repository inside it). A submodule that is not checked out is its pinned commit.
 *
 * The hash of a file git knows to be unchanged is read from its index, so only changed and untracked
 * files are read. A file changed under a content filter (line endings, LFS) hashes differently from its
 * committed form, which can only make it look changed.
 *
 * @param root - The top of the repository.
 * @param isIncluded - Whether a root-relative, `/`-separated path is wanted; the rest is not read.
 * @returns Root-relative path → `<mode> <hash>`.
 */
export async function hashRepositoryFiles(
    root: string,
    isIncluded: (file: string) => boolean,
): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    await collect('');
    return files;

    async function collect(prefix: string): Promise<void> {
        const repository = new GitRepository(path.join(root, prefix));
        const [index, changed, untracked] = await Promise.all([
            repository.git(['ls-files', '--stage', '-z']),
            repository.git(['diff-files', '--name-only', '-z', '--ignore-submodules=all']),
            repository.git(['ls-files', '--others', '--exclude-standard', '-z']),
        ]);

        const unread = new Set([...splitNul(changed), ...splitNul(untracked)]);
        const nested: string[] = [];
        for (const entry of splitNul(index)) {
            const match = /^(\d+) ([0-9a-f]+) (\d)\t(.*)$/s.exec(entry);
            if (!match) {
                throw new Error(`Unexpected line of git ls-files: ${entry}`);
            }
            const [, mode = '', hash = '', stage, name = ''] = match;
            if (mode === GITLINK_MODE) {
                const file = prefix + name;
                if (await new GitRepository(path.join(root, file)).isCheckedOut()) {
                    nested.push(`${file}/`);
                } else if (isIncluded(file)) {
                    files.set(file, `${mode} ${hash}`);
                }
            } else if (stage !== '0') {
                // Unmerged: what counts is the file with its conflict, not any side of it.
                unread.add(name);
            } else if (!unread.has(name) && isIncluded(prefix + name)) {
                files.set(prefix + name, `${mode} ${hash}`);
            }
        }

        for (const name of unread) {
            // Git lists an untracked repository as its directory.
            if (name.endsWith('/')) {
                nested.push(prefix + name);
            } else if (isIncluded(prefix + name)) {
                const state = await readState(path.join(root, prefix, name));
                if (state !== undefined) {
                    files.set(prefix + name, state);
                }
            }
        }
        for (const dir of nested) {
            await collect(dir);
        }
    }
}

/** A file's mode and blob hash as git would record them, or `undefined` when it is gone. */
async function readState(file: string): Promise<string | undefined> {
    try {
        const stats = await lstat(file);
        if (stats.isSymbolicLink()) {
            return `120000 ${hashBlob(Buffer.from(await readlink(file)))}`;
        }
        return `${stats.mode & 0o100 ? '100755' : '100644'} ${hashBlob(await readFile(file))}`;
    } catch (error) {
        if (isErrorCode(error, 'ENOENT') || isErrorCode(error, 'ENOTDIR')) {
            return undefined;
        }
        throw error;
    }
}

function hashBlob(content: Buffer): string {
    return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
}

function splitNul(output: string): string[] {
    return output.split('\0').filter(Boolean);
}
