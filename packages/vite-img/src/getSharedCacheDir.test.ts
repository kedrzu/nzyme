import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'bun:test';

import { getSharedCacheDir } from './getSharedCacheDir.js';

let dir: string;

beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'nzyme-img-git-')));
    const main = join(dir, 'main');
    git(dir, 'init', '--quiet', main);
    git(main, '-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--quiet', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '--quiet', '--detach', join(dir, 'worktree'));
    const superproject = join(dir, 'superproject');
    git(dir, 'init', '--quiet', superproject);
    git(superproject, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', main, 'app');
});

afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

test('a worktree and a subdirectory of the main checkout share the main checkout cache', () => {
    const expected = join(dir, 'main', '.cache', 'nzyme-img');

    expect(getSharedCacheDir(join(dir, 'worktree'))).toBe(expected);
    expect(getSharedCacheDir(join(dir, 'main'))).toBe(expected);
});

test('a submodule checkout, whose git dir sits under .git/modules, has no shared cache', () => {
    expect(getSharedCacheDir(join(dir, 'superproject', 'app'))).toBeUndefined();
});

test('outside a git repository there is no shared cache', () => {
    expect(getSharedCacheDir(dir)).toBeUndefined();
});

function git(cwd: string, ...args: string[]) {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
}
