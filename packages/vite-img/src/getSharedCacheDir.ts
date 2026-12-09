import { execFileSync } from 'node:child_process';
import { dirname, join, sep } from 'node:path';

/**
 * The image cache shared by every worktree of a git clone: `.cache/nzyme-img` in the main checkout, so an image is
 * encoded once per machine. `undefined` outside a git repository, without a git binary, or when that directory would
 * sit inside a `.git` directory (a submodule checkout, a `--separate-git-dir` layout), where Vite's dev server refuses
 * to serve files; each leaves the plugin on its own default.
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
    const cacheDir = join(dirname(gitCommonDir), '.cache', 'nzyme-img');
    // Vite's default `server.fs.deny` has `**/.git/**`, and deny wins over the `fs.allow` entry the plugin adds.
    return cacheDir.split(sep).includes('.git') ? undefined : cacheDir;
}
