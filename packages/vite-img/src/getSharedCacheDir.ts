import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

/**
 * The image cache shared by every worktree of a git clone: `.cache/nzyme-img` in the main checkout, so an image is
 * encoded once per machine. A submodule takes its superproject's cache, since its own git directory lives under the
 * superproject's `.git/`, which Vite's default `server.fs.deny` refuses to serve. `undefined` outside a git
 * repository or without a git binary, where the plugin falls back to `node_modules/.cache/nzyme-img`.
 */
export function getSharedCacheDir(cwd: string): string | undefined {
    const superproject = git(cwd, '--show-superproject-working-tree');
    if (superproject === undefined) {
        return undefined;
    }
    if (superproject) {
        return getSharedCacheDir(superproject);
    }
    // `<main checkout>/.git`, from the main checkout and from every worktree of it.
    const gitCommonDir = git(cwd, '--path-format=absolute', '--git-common-dir');
    return gitCommonDir === undefined ? undefined : join(dirname(gitCommonDir), '.cache', 'nzyme-img');
}

function git(cwd: string, ...args: string[]): string | undefined {
    try {
        return execFileSync('git', ['rev-parse', ...args], {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    } catch {
        return undefined;
    }
}
