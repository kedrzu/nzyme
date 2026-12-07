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

test('a branch with commits its remote-tracking ref lacks is left alone with a warning', async () => {
    const { logger, logs } = createTestLogger('fastForwardBranch');
    await main.raw(['commit', '--allow-empty', '-m', 'local only']);
    const localHead = (await main.revparse(['HEAD'])).trim();
    await main.checkout(['--detach']);

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await task.revparse(['main'])).trim()).toBe(localHead);
    expect(logs.some(log => log.level === 'warn')).toBe(true);
});

test('a branch paused mid-rebase in a sibling worktree is left alone with a warning', async () => {
    const { logger, logs } = createTestLogger('fastForwardBranch');
    await Bun.write(join(mainPath, 'file.txt'), 'local\n');
    await main.add('.');
    await main.commit('local');
    const localHead = (await main.revparse(['HEAD'])).trim();
    const remoteHead = (await main.raw(['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'remote'])).trim();
    await main.raw(['update-ref', 'refs/remotes/origin/main', remoteHead]);
    // Rebasing `main` onto `task` conflicts on file.txt and stops; `worktree list` then shows it detached.
    const stopped = await main.raw(['rebase', 'task']).then(
        () => false,
        () => true,
    );
    expect(stopped).toBe(true);

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await task.revparse(['main'])).trim()).toBe(localHead);
    expect(logs.some(log => log.level === 'warn' && log.message.includes('Could not fast-forward'))).toBe(true);
});

/**
 * Add a submodule `sub` to `main` at an old pin, then make `origin/main` a commit moving its gitlink to
 * a new pin. With `fetchable: false` the new pin is created after the submodule is cloned and its
 * remote is then deleted, so the main checkout's submodule cannot get the new pin.
 */
async function addSubmoduleBump(fetchable: boolean) {
    const subPath = join(root, 'sub');
    await simpleGit().raw(['init', '--initial-branch=main', subPath]);
    const sub = simpleGit(subPath);
    await sub.addConfig('user.email', 'test@example.com');
    await sub.addConfig('user.name', 'Test');
    await sub.addConfig('commit.gpgsign', 'false');
    await sub.raw(['commit', '--allow-empty', '-m', 'old pin']);
    const oldPin = (await sub.revparse(['HEAD'])).trim();
    if (fetchable) {
        await sub.raw(['commit', '--allow-empty', '-m', 'new pin']);
    }

    // Git refuses file:// submodule URLs by default; the fixture's submodule is a local repository.
    await simpleGit(mainPath, { unsafe: { allowUnsafeProtocolOverride: true } }).raw([
        '-c',
        'protocol.file.allow=always',
        'submodule',
        'add',
        subPath,
        'sub',
    ]);
    if (!fetchable) {
        await sub.raw(['commit', '--allow-empty', '-m', 'new pin']);
    }
    const newPin = (await sub.revparse(['HEAD'])).trim();
    if (!fetchable) {
        rmSync(subPath, { recursive: true, force: true });
    }

    await simpleGit(join(mainPath, 'sub')).checkout(oldPin);
    await main.add('.');
    await main.commit('add sub');
    await main.raw(['update-index', '--cacheinfo', `160000,${newPin},sub`]);
    await main.commit('bump sub');
    const bumpHead = (await main.revparse(['HEAD'])).trim();
    await main.raw(['reset', '--hard', 'HEAD~1']);
    await main.raw(['update-ref', 'refs/remotes/origin/main', bumpHead]);

    return { newPin, bumpHead };
}

test('a submodule whose gitlink the incoming commit moves is checked out at the new pin', async () => {
    const { logger } = createTestLogger('fastForwardBranch');
    const { newPin, bumpHead } = await addSubmoduleBump(true);

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await main.revparse(['HEAD'])).trim()).toBe(bumpHead);
    expect(await main.raw(['status', '--porcelain'])).toBe('');
    expect((await simpleGit(join(mainPath, 'sub')).revparse(['HEAD'])).trim()).toBe(newPin);
});

test('a submodule update that fails after the merge is reported apart from a failed fast-forward', async () => {
    const { logger, logs } = createTestLogger('fastForwardBranch');
    const { bumpHead } = await addSubmoduleBump(false);

    await fastForwardBranch(task, 'main', logger, 'main repository');

    expect((await main.revparse(['HEAD'])).trim()).toBe(bumpHead);
    const warnings = logs.filter(log => log.level === 'warn').map(log => log.message);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(mainPath);
    expect(warnings[0]).toContain('git submodule update --init --recursive');
    expect(warnings[0]).not.toContain('Could not fast-forward');
});
