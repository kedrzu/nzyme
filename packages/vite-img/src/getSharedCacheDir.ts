import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

/**
 * The image cache shared by every worktree of a git clone: `.cache/nzyme-img` in the main checkout, so an image is
 * encoded once per machine. `undefined` outside a git repository or without a git binary, which leaves the plugin on
 * its own default.
 */
export function getSharedCacheDir(cwd: string): string | undefined {
    let gitCommonDir: string;
    try {
        // `<main checkout>/.git`, from the main checkout and from every worktree of it.
        gitCommonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    } catch {
        return undefined;
    }
    return join(dirname(gitCommonDir), '.cache', 'nzyme-img');
}
