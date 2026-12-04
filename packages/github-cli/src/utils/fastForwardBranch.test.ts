import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { simpleGit } from 'simple-git';
import type { SimpleGit } from 'simple-git';

import { createTestLogger } from '@nzyme/logging';

import { fastForwardBranch } from './fastForwardBranch.js';

// Every test builds real git repositories, which outgrow the 5 s default under a loaded full run.
setDefaultTimeout(60_000);

let root: string;
let mainPath: string;
let taskPath: string;
let main: SimpleGit;
let task: SimpleGit;
let oldHead: string;
let newHead: string;

/**
 * A clone with `main` checked out in its main worktree and a sibling `task` worktree, the shape of a
 * product repo's main checkout plus a task worktree. `origin/main` is one commit ahead of `main`;
 * it is written directly, since the tests only need the remote-tracking ref, not a remote.
 */
beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'fast-forward-branch-')));
    mainPath = join(root, 'main');
    taskPath = join(root, 'task');

    await simpleGit().raw(['init', '--initial-branch=main', mainPath]);
    main = simpleGit(mainPath);
    await main.addConfig('user.email', 'test@example.com');
    await main.addConfig('user.name', 'Test');
    await main.addConfig('commit.gpgsign', 'false');

    await Bun.write(join(mainPath, 'file.txt'), 'old\n');
    await main.add('.');
    await main.commit('old');
    oldHead = (await main.revparse(['HEAD'])).trim();

    await main.raw(['worktree', 'add', '-b', 'task', taskPath]);
    task = simpleGit(taskPath);
    await Bun.write(join(taskPath, 'file.txt'), 'new\n');
    await task.add('.');
    await task.commit('new');
    newHead = (await task.revparse(['HEAD'])).trim();
    await task.raw(['update-ref', 'refs/remotes/origin/main', newHead]);
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

test('a clean sibling worktree holding the branch is fast-forwarded in place', async () => {
    const { logger } = createTestLogger('fastForwardBranch');

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await main.revparse(['HEAD'])).trim()).toBe(newHead);
    expect(await main.raw(['status', '--porcelain'])).toBe('');
    expect(await Bun.file(join(mainPath, 'file.txt')).text()).toBe('new\n');
});

test('a dirty sibling worktree holding the branch is left alone with a warning naming it', async () => {
    const { logger, logs } = createTestLogger('fastForwardBranch');
    await Bun.write(join(mainPath, 'wip.txt'), 'uncommitted\n');

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await main.revparse(['main'])).trim()).toBe(oldHead);
    expect((await main.status()).files.map(file => file.path)).toEqual(['wip.txt']);
    expect(logs.some(log => log.level === 'warn' && log.message.includes(mainPath))).toBe(true);
});

test('a branch checked out nowhere is moved to its remote-tracking ref', async () => {
    const { logger } = createTestLogger('fastForwardBranch');
    await main.checkout(['--detach']);

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await task.revparse(['main'])).trim()).toBe(newHead);
});
