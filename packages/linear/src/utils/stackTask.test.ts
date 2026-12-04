import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { LinearClient } from '@linear/sdk';
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';
import type { GithubConfig } from '@nzyme/github-cli/GithubConfig.js';
import type { GithubClient } from '@nzyme/github-cli/utils/createGithubClient.js';
import { readStackNodeTitle } from '@nzyme/github-cli/utils/stackNodeTitle.js';
import { createTestLogger } from '@nzyme/logging';

import { stackTask } from './stackTask.js';

// Every test builds a real repository and pushes to it.
setDefaultTimeout(60_000);

const GITHUB_CONFIG: GithubConfig = { owner: 'acme', repo: 'main', token: 'ghp_test' };
const ISSUE_ID = 'ABC-1';
const TASK_BRANCH = 'abc-1-work';
const NODE_BRANCH = `${TASK_BRANCH}--s2`;

let root: string;
let originalCwd: string;

beforeEach(() => {
    originalCwd = process.cwd();
    root = mkdtempSync(join(tmpdir(), 'stack-task-'));
});

afterEach(() => {
    process.chdir(originalCwd);
    rmSync(root, { recursive: true, force: true });
});

// Turning a lone pull request into a stack is the one moment the bottom node's logical title can be
// recorded, so a missing `--bottom` must stop the command before it leaves a branch or a pull request
// behind that the retry would then trip over.
test('creating a stack without --bottom is refused before any branch or GitHub write', async () => {
    const mainPath = setupTaskRepo(root);
    const github = createFakeGithub();
    process.chdir(mainPath);

    const failure = stackTask(createParams(github.client, undefined));
    await expect(failure).rejects.toThrow(UsageError);
    await expect(failure).rejects.toThrow(/--bottom/);

    expect(github.writes).toEqual([]);
    expect(git(mainPath, 'branch', '--list', NODE_BRANCH)).toBe('');
    expect(git(mainPath, 'ls-remote', '--heads', 'origin', NODE_BRANCH)).toBe('');
    expect(git(mainPath, 'branch', '--show-current')).toBe(TASK_BRANCH);
});

test('with --bottom the bottom node records its title and the new node is titled with its logical name only', async () => {
    const mainPath = setupTaskRepo(root);
    const github = createFakeGithub();
    process.chdir(mainPath);

    await stackTask(createParams(github.client, 'Schema'));

    expect(github.writes.map(write => write.kind)).toEqual(['update', 'create', 'createStack']);

    const [update, create, createStack] = github.writes;
    expect(update).toMatchObject({ kind: 'update', pull_number: 10 });
    expect(readStackNodeTitle(update?.body ?? null)).toBe('Schema');
    expect(update?.body?.startsWith('Task description')).toBe(true);
    expect(create).toMatchObject({ kind: 'create', title: 'Endpoint', head: NODE_BRANCH, base: TASK_BRANCH });
    expect(createStack).toMatchObject({ kind: 'createStack', pull_requests: [10, 11] });
});

/**
 * A write the fake GitHub received, in order.
 */
interface FakeWrite {
    kind: 'create' | 'createStack' | 'update';
    pull_number?: number;
    title?: string;
    body?: string;
    head?: string;
    base?: string;
    pull_requests?: number[];
}

/**
 * A `GithubClient` stub where the task has one open, unstacked pull request (#10 on {@link TASK_BRANCH})
 * and nothing merged. Every write is recorded in `writes`; a new pull request gets number 11.
 */
function createFakeGithub(): { client: GithubClient; writes: FakeWrite[] } {
    const writes: FakeWrite[] = [];
    const bottomPr = {
        number: 10,
        title: `[${ISSUE_ID}] Work`,
        body: 'Task description',
        state: 'open',
        merged_at: null,
        head: { ref: TASK_BRANCH, sha: 'sha-10' },
        base: { ref: 'main' },
    };

    const client = {
        request: (route: string, params: { pull_requests?: number[] }) => {
            if (route === 'GET /repos/{owner}/{repo}/stacks') {
                return Promise.resolve({ status: 200, data: [] });
            }

            if (route === 'POST /repos/{owner}/{repo}/stacks') {
                writes.push({ kind: 'createStack', pull_requests: params.pull_requests });
                return Promise.resolve({
                    status: 201,
                    data: { number: 1, base: { ref: 'main' }, open: true, pull_requests: [] },
                });
            }

            return Promise.reject(new Error(`Unexpected request ${route}`));
        },
        rest: {
            pulls: {
                list: (query: { state: string }) => Promise.resolve({ data: query.state === 'open' ? [bottomPr] : [] }),
                get: () => Promise.resolve({ data: bottomPr }),
                update: (params: { pull_number: number; body?: string }) => {
                    writes.push({ kind: 'update', pull_number: params.pull_number, body: params.body });
                    return Promise.resolve({ data: bottomPr });
                },
                create: (params: { title: string; head: string; base: string }) => {
                    writes.push({ kind: 'create', title: params.title, head: params.head, base: params.base });
                    return Promise.resolve({
                        data: {
                            id: 11,
                            number: 11,
                            title: params.title,
                            body: '',
                            html_url: 'https://github.com/pr/11',
                        },
                    });
                },
            },
        },
    } as unknown as GithubClient;

    return { client, writes };
}

/**
 * Parameters for stacking the node `Endpoint` on {@link ISSUE_ID}, with the given `--bottom` title.
 */
function createParams(githubClient: GithubClient, bottomTitle: string | undefined): Parameters<typeof stackTask>[0] {
    const issue = { title: 'Work', description: 'Task description', url: 'https://linear.app/acme/issue/ABC-1' };

    return {
        issueId: ISSUE_ID,
        nodeTitle: 'Endpoint',
        bottomTitle,
        linearClient: { issue: () => Promise.resolve(issue) } as unknown as LinearClient,
        githubClient,
        githubConfig: GITHUB_CONFIG,
        logger: createTestLogger('stackTask').logger,
    };
}

/**
 * Build a clone whose task branch {@link TASK_BRANCH} is pushed, clean and checked out — ready to stack on.
 */
function setupTaskRepo(dir: string): string {
    const remote = join(dir, 'origin.git');
    const mainPath = join(dir, 'main');

    git(dir, 'init', '--bare', '--initial-branch=main', remote);
    git(dir, 'clone', remote, mainPath);
    // The code under test commits through its own git instances, which carry no identity.
    git(mainPath, 'config', 'user.email', 't@t');
    git(mainPath, 'config', 'user.name', 't');
    git(mainPath, 'config', 'commit.gpgsign', 'false');
    git(mainPath, 'checkout', '-b', 'main');
    git(mainPath, 'commit', '--allow-empty', '-m', 'main c0');
    git(mainPath, 'push', '-u', 'origin', 'main');
    git(mainPath, 'checkout', '-b', TASK_BRANCH);
    git(mainPath, 'commit', '--allow-empty', '-m', 'schema');
    git(mainPath, 'push', '-u', 'origin', TASK_BRANCH);

    return mainPath;
}

/**
 * Run git in `cwd` and return its trimmed stdout, failing the test on a non-zero exit.
 */
function git(cwd: string, ...args: string[]): string {
    const result = Bun.spawnSync(['git', ...args], { cwd });
    if (result.exitCode !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
    }

    return result.stdout.toString().trim();
}
