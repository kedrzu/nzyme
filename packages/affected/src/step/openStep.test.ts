import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';

import type { AffectedStepConfig } from '../base/AffectedConfig.js';
import { openStep } from './openStep.js';
import { findUnrelatedCargoDirs } from './readCargoPackages.js';

setDefaultTimeout(60_000);

const COMMAND = ['run', 'tests'];

let dir = '';
let repo = '';

beforeEach(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nzyme-step-')));
    repo = path.join(dir, 'repo');
    await write('.gitignore', 'out/\n');
    await write('src/a.ts', 'a');
    await write('docs/a.md', 'a');
    await configure({ ignore: ['docs/**'] });
    git('init', '-q', '-b', 'main');
    commit();
});

afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

test('a step is skipped on the inputs it passed on, and runs on any others', async () => {
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: undefined });
    expect(await pass()).toBeUndefined();
    expect(await decide()).toMatchObject({ skip: true });

    await write('src/a.ts', 'b');
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: ['src/a.ts'] });
    // The same content, committed or not, is the same input.
    await pass();
    commit();
    expect(await decide()).toMatchObject({ skip: true });
    await write('src/a.ts', 'a');
    expect(await decide()).toMatchObject({ skip: true });
});

test('files added, deleted, renamed, made executable or replaced by a link are changes', async () => {
    await pass();
    const changes: (() => Promise<unknown>)[] = [
        () => write('new/file.txt', ''),
        () => fs.rm(path.join(repo, 'src/a.ts')),
        () => fs.rename(path.join(repo, 'src/a.ts'), path.join(repo, 'src/b.ts')),
        () => fs.chmod(path.join(repo, 'src/a.ts'), 0o755),
        async () => {
            await fs.rm(path.join(repo, 'src/a.ts'));
            await fs.symlink('../docs/a.md', path.join(repo, 'src/a.ts'));
        },
    ];
    for (const change of changes) {
        await change();
        expect(await decide()).toMatchObject({ skip: false, reason: 'inputs' });
        git('clean', '-qfd');
        git('checkout', '-q', '.');
        expect(await decide()).toMatchObject({ skip: true });
    }
});

test('what the configuration or git ignores is no input', async () => {
    await pass();
    await write('docs/a.md', 'b');
    await write('docs/new.md', 'b');
    await write('out/build.js', 'b');
    expect(await decide()).toMatchObject({ skip: true });
});

test('another command, directory, configuration or answer of a probe is another step', async () => {
    await write('docs/version', '1');
    await configure({ ignore: ['docs/**', 'package.json'], probes: ['cat docs/version'] });
    await pass();
    expect(await decide()).toMatchObject({ skip: true });
    expect(await decide({ command: ['run', 'others'] })).toEqual({ skip: false, reason: 'inputs', changed: [] });
    expect(await decide({ cwd: 'src' })).toMatchObject({ skip: false });

    await write('docs/version', '2');
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: [] });
    await write('docs/version', '1');
    await configure({ ignore: ['docs/**', 'package.json', 'x'], probes: ['cat docs/version'] });
    expect(await decide()).toMatchObject({ skip: false });

    await configure({ probes: ['exit 3'] });
    await expect(decide()).rejects.toThrow('exit 3');
});

test('a pass counts in every worktree of the clone, but its outputs only where they are', async () => {
    await configure({ outputs: ['out/**'] });
    commit();
    expect(await pass()).toBe('no-outputs');
    await write('out/build.js', 'built');
    expect(await pass()).toBeUndefined();
    expect(await decide()).toMatchObject({ skip: true });

    git('worktree', 'add', '-q', '--detach', '../other');
    const other = path.join(dir, 'other');
    expect(await decide({ root: other })).toEqual({ skip: false, reason: 'outputs' });

    await write('out/build.js', 'built of something else');
    expect(await decide()).toEqual({ skip: false, reason: 'outputs' });

    await configure({});
    commit();
    await pass();
    git('-C', other, 'checkout', '-q', '--detach', 'main');
    expect(await decide({ root: other })).toMatchObject({ skip: true });
});

test('outputs of other inputs do not pass for the current ones', async () => {
    await configure({ outputs: ['out/**'] });
    await write('out/build.js', 'of a');
    await pass();
    await write('src/a.ts', 'b');
    await write('out/build.js', 'of b');
    await pass();
    // Passed on once, but what is there now was made of `b`.
    await write('src/a.ts', 'a');
    expect(await decide()).toEqual({ skip: false, reason: 'outputs' });
});

test('an input changed during the run leaves no record, and a failure takes one back', async () => {
    const step = await openStep({ root: repo, step: 'check', command: COMMAND });
    const state = await step.readState();
    await write('src/a.ts', 'b');
    expect(await step.recordPass(state)).toBe('edited');
    expect(await decide()).toMatchObject({ skip: false });

    await pass();
    const passed = await step.readState();
    expect(await step.recordFailure(passed)).toBe(true);
    expect(await step.recordFailure(passed)).toBe(false);
    expect(await decide()).toMatchObject({ skip: false });
});

test('the files of a submodule count, and so does its commit when it is not checked out', async () => {
    const library = path.join(dir, 'library');
    await fs.mkdir(library);
    await fs.writeFile(path.join(library, 'lib.ts'), 'a');
    git('-C', library, 'init', '-q');
    git('-C', library, 'add', '-A');
    git('-C', library, 'commit', '-qm', 'a');
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', library, 'library');
    commit();
    await pass();
    await write('library/lib.ts', 'b');
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: ['library/lib.ts'] });

    git('submodule', '--quiet', 'deinit', '--force', 'library');
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: ['library', 'library/lib.ts'] });
});

test('a file in conflict is its content on the disk', async () => {
    git('switch', '-qc', 'theirs');
    await write('src/a.ts', 'theirs');
    commit();
    git('switch', '-q', 'main');
    await write('src/a.ts', 'ours');
    commit();
    expect(() => git('merge', '-q', 'theirs')).toThrow();
    await write('src/a.ts', 'both');
    await pass();
    expect(await decide()).toMatchObject({ skip: true });
    await write('src/a.ts', 'both, otherwise');
    expect(await decide()).toEqual({ skip: false, reason: 'inputs', changed: ['src/a.ts'] });
});

test('of a Cargo workspace only the packages the step is built from count, and every manifest', () => {
    const packages = [
        { name: 'rules', dir: 'crates/rules', dependencies: [] },
        { name: 'bots', dir: 'crates/bots', dependencies: ['crates/rules'] },
        { name: 'scene', dir: 'crates/scene', dependencies: ['crates/rules'] },
        { name: 'app', dir: 'crates/app', dependencies: ['crates/scene', 'crates/bots'] },
        { name: 'root', dir: '', dependencies: [] },
    ];
    expect(findUnrelatedCargoDirs(packages, ['bots'])).toEqual(['crates/scene', 'crates/app']);
    expect(findUnrelatedCargoDirs(packages, ['app'])).toEqual([]);
    expect(() => findUnrelatedCargoDirs(packages, ['gone'])).toThrow('`gone`');
});

test('a step that is not configured throws', async () => {
    await expect(openStep({ root: repo, step: 'toString', command: COMMAND })).rejects.toThrow('No step `toString`');
});

interface Where {
    root?: string;
    command?: string[];
    cwd?: string;
}

async function open({ root = repo, command = COMMAND, cwd }: Where) {
    const step = await openStep({ root, step: 'check', command, cwd });
    return { step, state: await step.readState() };
}

async function decide(where: Where = {}) {
    const { step, state } = await open(where);
    return await step.decide(state);
}

async function pass(where: Where = {}) {
    const { step, state } = await open(where);
    return await step.recordPass(state);
}

async function configure(check: Partial<AffectedStepConfig>) {
    await write('package.json', JSON.stringify({ name: 'fixture', nzyme: { affected: { steps: { check } } } }));
}

async function write(file: string, content: string) {
    const target = path.join(repo, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
}

function commit() {
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'change');
}

function git(...args: string[]) {
    execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
        cwd: repo,
        stdio: 'pipe',
        env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_AUTHOR_NAME: 'nzyme test',
            GIT_AUTHOR_EMAIL: 'test@nzyme.invalid',
            GIT_COMMITTER_NAME: 'nzyme test',
            GIT_COMMITTER_EMAIL: 'test@nzyme.invalid',
        },
    });
}
