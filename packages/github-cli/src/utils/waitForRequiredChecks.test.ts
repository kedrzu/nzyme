import { expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';
import { createTestLogger } from '@nzyme/logging';

import type { GithubConfig } from '../GithubConfig.js';
import type { GithubClient } from './createGithubClient.js';
import { waitForRequiredChecks } from './waitForRequiredChecks.js';

const CONFIG: GithubConfig = { owner: 'acme', repo: 'widgets', token: 'ghp_test' };

interface CheckRun {
    name: string;
    status: string;
    conclusion: string | null;
    check_suite?: { id: number };
    details_url?: string;
}

interface CommitStatus {
    context: string;
    state: string;
}

interface ClientState {
    /** mergeable_state values returned by successive pulls.get calls (last one repeats). */
    mergeableStates: string[];
    /** head.sha values returned by successive pulls.get calls (last one repeats). Defaults to 'sha-1'. */
    headShas?: string[];
    /** check_runs returned by successive checks.listForRef calls (last one repeats). */
    checkRuns?: CheckRun[][];
    /** combined.statuses returned by successive getCombinedStatusForRef calls (last one repeats). */
    statuses?: CommitStatus[][];
    /** Checks the rules of `main` require. */
    requiredChecks?: string[];
}

function pick<T>(values: T[] | undefined, call: number, fallback: T): T {
    if (!values || values.length === 0) {
        return fallback;
    }
    return values[Math.min(call, values.length - 1)] ?? fallback;
}

function createClient(state: ClientState): GithubClient {
    let getCall = 0;
    let checksCall = 0;
    let statusCall = 0;
    return {
        rest: {
            pulls: {
                get() {
                    const mergeableState = pick(state.mergeableStates, getCall, 'clean');
                    const headSha = pick(state.headShas, getCall, 'sha-1');
                    getCall++;
                    return Promise.resolve({
                        data: { mergeable_state: mergeableState, head: { sha: headSha } },
                    });
                },
            },
            checks: {
                listForRef() {
                    const checkRuns = pick(state.checkRuns, checksCall, []);
                    checksCall++;
                    return Promise.resolve({ data: { check_runs: checkRuns } });
                },
            },
            repos: {
                getCombinedStatusForRef() {
                    const statuses = pick(state.statuses, statusCall, []);
                    statusCall++;
                    return Promise.resolve({ data: { statuses } });
                },
                getBranchRules({ branch }: { branch: string }) {
                    const required = branch === 'main' ? (state.requiredChecks ?? []) : [];
                    return Promise.resolve({
                        data: [
                            { type: 'deletion' },
                            {
                                type: 'required_status_checks',
                                parameters: { required_status_checks: required.map(context => ({ context })) },
                            },
                        ],
                    });
                },
            },
        },
    } as unknown as GithubClient;
}

/**
 * A client serving several pull requests at once: each gets its own {@link createClient} state and a
 * distinct head SHA (`sha-<number>`), so check lookups by ref reach the right pull request.
 */
function createMultiClient(states: Record<number, ClientState>): GithubClient {
    const clients = new Map(
        Object.entries(states).map(([number, state]) => [
            Number(number),
            createClient({ headShas: [`sha-${number}`], ...state }),
        ]),
    );
    const byRef = (ref: string) => clients.get(Number(ref.replace('sha-', '')))!;

    return {
        rest: {
            pulls: {
                get: ({ pull_number }: { pull_number: number }) => clients.get(pull_number)!.rest.pulls.get(),
            },
            checks: {
                listForRef: ({ ref }: { ref: string }) => byRef(ref).rest.checks.listForRef(),
            },
            repos: {
                getCombinedStatusForRef: ({ ref }: { ref: string }) => byRef(ref).rest.repos.getCombinedStatusForRef(),
                getBranchRules: () => Promise.resolve({ data: [] }),
            },
        },
    } as unknown as GithubClient;
}

test('resolves immediately when mergeable_state is clean and there are no checks', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({ mergeableStates: ['clean'] });

    await waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 });
});

test('resolves when all check runs have completed successfully', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['unstable'],
        checkRuns: [
            [
                { name: 'ci', status: 'completed', conclusion: 'success' },
                { name: 'lint', status: 'completed', conclusion: 'skipped' },
            ],
        ],
    });

    await waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 });
});

test('waits while a check is pending, then resolves once it completes', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked', 'unstable'],
        checkRuns: [
            [{ name: 'ci', status: 'in_progress', conclusion: null }],
            [{ name: 'ci', status: 'completed', conclusion: 'success' }],
        ],
    });

    await waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 });
});

test('throws when a check run has failed', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        checkRuns: [[{ name: 'unit-tests', status: 'completed', conclusion: 'failure' }]],
    });

    await expect(
        waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('throws when a non-required check fails even though mergeable_state is unstable', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['unstable'],
        checkRuns: [[{ name: 'optional-e2e', status: 'completed', conclusion: 'failure' }]],
    });

    await expect(
        waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('throws when a commit status reports failure', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        statuses: [[{ context: 'deploy', state: 'failure' }]],
    });

    await expect(
        waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('throws when the PR is dirty (conflicts with base)', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({ mergeableStates: ['dirty'] });

    await expect(
        waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('throws after the timeout while a check is still pending', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        checkRuns: [[{ name: 'ci', status: 'in_progress', conclusion: null }]],
    });

    await expect(
        waitForRequiredChecks({
            trunk: 'main',
            client,
            config: CONFIG,
            prs: [{ number: 1 }],
            logger,
            intervalMs: 0,
            timeoutMs: 0,
        }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('ignores the stale head SHA and resolves once GitHub reports the expected commit', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    // First poll reports the previous commit (which carried a failing check); the gate must skip it
    // entirely (no check evaluation) and wait for the expected commit, whose checks pass.
    const client = createClient({
        mergeableStates: ['blocked', 'unstable'],
        headShas: ['old-sha', 'new-sha'],
        checkRuns: [[{ name: 'submodules-merged', status: 'completed', conclusion: 'success' }]],
    });

    await waitForRequiredChecks({
        trunk: 'main',
        client,
        config: CONFIG,
        prs: [{ number: 1, expectedHeadSha: 'new-sha' }],
        logger,
        intervalMs: 0,
    });
});

test('aborts on a failing check once the expected head SHA is reported', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        headShas: ['new-sha'],
        checkRuns: [[{ name: 'submodules-merged', status: 'completed', conclusion: 'failure' }]],
    });

    await expect(
        waitForRequiredChecks({
            trunk: 'main',
            client,
            config: CONFIG,
            prs: [{ number: 1, expectedHeadSha: 'new-sha' }],
            logger,
            intervalMs: 0,
        }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('throws after the timeout when the expected head SHA never registers', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['clean'],
        headShas: ['old-sha'],
    });

    await expect(
        waitForRequiredChecks({
            trunk: 'main',
            client,
            config: CONFIG,
            prs: [{ number: 1, expectedHeadSha: 'new-sha' }],
            logger,
            intervalMs: 0,
            timeoutMs: 0,
        }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('with expectedHeadSha set, does not pass on clean + zero checks (suppresses no-CI escape)', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    // Head SHA matches and mergeable_state is clean, but no checks have registered yet. Because a
    // freshly-pushed commit is expected to run CI, the gate must keep waiting rather than pass — so
    // it eventually times out instead of resolving.
    const client = createClient({
        mergeableStates: ['clean'],
        headShas: ['new-sha'],
    });

    await expect(
        waitForRequiredChecks({
            trunk: 'main',
            client,
            config: CONFIG,
            prs: [{ number: 1, expectedHeadSha: 'new-sha' }],
            logger,
            intervalMs: 0,
            timeoutMs: 0,
        }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('ignores a cancelled check run superseded by a newer suite of the same name', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    // What a `ready_for_review` re-run leaves behind: `concurrency` cancelled the first Build and
    // both runs stay pinned to the same head SHA.
    const client = createClient({
        mergeableStates: ['unstable'],
        checkRuns: [
            [
                { name: 'Build', status: 'completed', conclusion: 'success', check_suite: { id: 200 } },
                { name: 'Build', status: 'completed', conclusion: 'cancelled', check_suite: { id: 100 } },
            ],
        ],
    });

    await waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 });
});

test('keeps waiting when the superseding run of a cancelled check is still in progress', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked', 'unstable'],
        checkRuns: [
            [
                { name: 'Build', status: 'in_progress', conclusion: null, check_suite: { id: 200 } },
                { name: 'Build', status: 'completed', conclusion: 'cancelled', check_suite: { id: 100 } },
            ],
            [
                { name: 'Build', status: 'completed', conclusion: 'success', check_suite: { id: 200 } },
                { name: 'Build', status: 'completed', conclusion: 'cancelled', check_suite: { id: 100 } },
            ],
        ],
    });

    await waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 });
});

test('throws when the newest suite of a check run is the cancelled one', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        checkRuns: [
            [
                { name: 'Build', status: 'completed', conclusion: 'cancelled', check_suite: { id: 200 } },
                { name: 'Build', status: 'completed', conclusion: 'success', check_suite: { id: 100 } },
            ],
        ],
    });

    await expect(
        waitForRequiredChecks({ trunk: 'main', client, config: CONFIG, prs: [{ number: 1 }], logger, intervalMs: 0 }),
    ).rejects.toBeInstanceOf(UsageError);
});

test('aborts on a red pull request without waiting for another one that is still pending', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    // The stack-node case: the bottom node's CI is still running while a node above it has already
    // failed. The failure must surface now, naming the node and linking its run.
    const client = createMultiClient({
        1: { mergeableStates: ['blocked'], checkRuns: [[{ name: 'Build', status: 'in_progress', conclusion: null }]] },
        2: {
            mergeableStates: ['blocked'],
            checkRuns: [
                [
                    {
                        name: 'Build',
                        status: 'completed',
                        conclusion: 'failure',
                        details_url: 'https://github.com/acme/widgets/actions/runs/7/job/8',
                    },
                ],
            ],
        },
    });

    const gate = waitForRequiredChecks({
        trunk: 'main',
        client,
        config: CONFIG,
        prs: [{ number: 1 }, { number: 2, label: 'task--s2' }],
        logger,
        intervalMs: 0,
    });

    await expect(gate).rejects.toThrow(
        'PR #2 (task--s2) has failing checks:\n   Build — https://github.com/acme/widgets/actions/runs/7/job/8',
    );
});

test('resolves only once every pull request has passed', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createMultiClient({
        1: { mergeableStates: ['clean'], checkRuns: [[{ name: 'Build', status: 'completed', conclusion: 'success' }]] },
        2: {
            mergeableStates: ['blocked', 'blocked', 'clean'],
            checkRuns: [
                [{ name: 'Build', status: 'in_progress', conclusion: null }],
                [{ name: 'Build', status: 'in_progress', conclusion: null }],
                [{ name: 'Build', status: 'completed', conclusion: 'success' }],
            ],
        },
    });

    await waitForRequiredChecks({
        trunk: 'main',
        client,
        config: CONFIG,
        prs: [{ number: 1 }, { number: 2 }],
        logger,
        intervalMs: 0,
    });
});

// A PR just taken out of draft: the build skipped the draft under another name, and the run its
// un-drafting starts has not registered yet. Everything reported so far is green.
test('waits for a required check that has not reported yet', async () => {
    const skippedOnDraft = { name: 'Build (skipped on draft)', status: 'completed', conclusion: 'skipped' };
    const title = { name: 'Title', status: 'completed', conclusion: 'success' };
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        requiredChecks: ['Build', 'Title'],
        checkRuns: [
            [skippedOnDraft, title],
            [skippedOnDraft, title, { name: 'Build', status: 'in_progress', conclusion: null }],
            [skippedOnDraft, title, { name: 'Build', status: 'completed', conclusion: 'failure' }],
        ],
    });

    await expect(
        waitForRequiredChecks({
            client,
            config: CONFIG,
            prs: [{ number: 7 }],
            trunk: 'main',
            logger,
            intervalMs: 1,
            timeoutMs: 1000,
        }),
    ).rejects.toThrow('has failing checks:\n   Build');
});

test('names the required check that never reported when it times out', async () => {
    const { logger } = createTestLogger('waitForRequiredChecks');
    const client = createClient({
        mergeableStates: ['blocked'],
        requiredChecks: ['Build'],
        checkRuns: [[{ name: 'Title', status: 'completed', conclusion: 'success' }]],
    });

    await expect(
        waitForRequiredChecks({
            client,
            config: CONFIG,
            prs: [{ number: 7 }],
            trunk: 'main',
            logger,
            intervalMs: 1,
            timeoutMs: 30,
        }),
    ).rejects.toThrow('required checks that never reported: Build');
});
