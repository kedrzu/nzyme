import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';

const CLI_PATH = new URL('../cli.ts', import.meta.url).pathname;

// Every test spawns the CLI against a real git repository.
setDefaultTimeout(60_000);

let repo = '';

beforeAll(async () => {
    repo = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nzyme-git-affected-step-')));
    await fs.writeFile(
        path.join(repo, 'package.json'),
        JSON.stringify({ name: 'fixture', nzyme: { affected: { steps: { check: { ignore: ['log', 'verdict'] } } } } }),
    );
    execFileSync('git', ['init', '-q'], { cwd: repo });
});

afterAll(async () => {
    await fs.rm(repo, { recursive: true, force: true });
});

test('runs a command once per state of its inputs, and passes its exit code through', async () => {
    const check = ['check', '--', 'sh', '-c', 'echo "ran $0" >> log; exit $(cat verdict)', '--flag'];
    await write('verdict', '3');
    await expectStep(check, 3, 'no pass recorded');
    await write('verdict', '0');
    expect(await runStep(check)).toMatchObject({ exitCode: 0 });
    await expectStep(check, 0, 'skipped, passed on');
    expect(await fs.readFile(path.join(repo, 'log'), 'utf8')).toBe('ran --flag\nran --flag\n');

    await write('a.ts', '');
    expect((await runStep(check)).stderr).toContain('changed since its latest pass: a.ts');

    // `verdict` is an input the configuration hides: a forced run tells, and the step is not skipped again.
    await write('verdict', '4');
    expect((await runStep(check)).stderr).toContain('skipped');
    await expectStep(['--force', ...check], 4, 'failed on inputs it had passed on');
    expect((await runStep(check)).exitCode).toBe(4);
});

test('a command that changes its own inputs passes without a record', async () => {
    await expectStep(['check', '--', 'sh', '-c', 'echo x >> changed.ts'], 0, 'not recorded');
});

test('no command, no such step and no such program fail', async () => {
    expect((await runStep(['check'])).exitCode).not.toBe(0);
    expect((await runStep(['other', '--', 'true'])).exitCode).not.toBe(0);
    expect((await runStep(['check', '--', 'no-such-program-at-all'])).exitCode).toBe(127);
});

async function write(file: string, content: string) {
    await fs.writeFile(path.join(repo, file), content);
}

/** Runs the step and expects its exit code and what it reports. */
async function expectStep(args: string[], exitCode: number, report: string) {
    const result = await runStep(args);
    expect(result.stderr).toContain(report);
    expect(result.exitCode).toBe(exitCode);
}

async function runStep(args: string[]) {
    const child = Bun.spawn([process.execPath, '--conditions=source', CLI_PATH, 'git', 'affected-step', ...args], {
        cwd: repo,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    return { stdout, stderr, exitCode };
}
