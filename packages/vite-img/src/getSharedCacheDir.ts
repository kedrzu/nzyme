import { execFileSync } from 'node:child_process';
import { dirname, join, sep } from 'node:path';

/**
 * The image cache shared by every worktree of a git clone: `.cache/nzyme-img` in the main checkout, so an image is
 * encoded once per machine. A submodule takes its superproject's cache, since its own git directory lives under the
 * superproject's `.git/modules`. `undefined` outside a git repository, without a git binary, or when the directory
 * would still sit inside a `.git` directory (a `--separate-git-dir` layout), where Vite's dev server refuses to serve
 * files; the plugin then falls back to `node_modules/.cache/nzyme-img`.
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
    if (gitCommonDir === undefined) {
        return undefined;
    }
    const cacheDir = join(dirname(gitCommonDir), '.cache', 'nzyme-img');
    // Vite's default `server.fs.deny` has `**/.git/**`, and deny wins over the `fs.allow` entry the plugin adds.
    return cacheDir.split(sep).includes('.git') ? undefined : cacheDir;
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
