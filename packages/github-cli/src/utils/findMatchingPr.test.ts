import { describe, expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';

import type { GithubConfig } from '../GithubConfig.js';
import type { GithubClient } from './createGithubClient.js';
import {
    findAllMatchingPrs,
    findBestMatchingPr,
    findMatchingPr,
    findMergedPr,
    findMergedPrForBranch,
    findOpenPrForBranch,
    findTaskPrs,
    resolveNodePr,
} from './findMatchingPr.js';

const CONFIG: GithubConfig = { owner: 'acme', repo: 'widgets', token: 'ghp_test' };

interface FakePr {
    number: number;
    title: string;
    branch: string;
    state?: 'closed' | 'open';
    mergedAt?: string | null;
    updatedAt?: string;
    /**
     * `owner/repo` of the repository the head branch lives in; the configured repository when
     * omitted, `null` when that repository no longer exists.
     */
    headRepository?: string | null;
}

/**
 * Build a client whose `pulls.list` answers with the given PRs, split by the `state` parameter the
 * way the real endpoint does.
 */
function createClient(prs: FakePr[]): GithubClient {
    const data = prs.map(pr => ({
        number: pr.number,
        title: pr.title,
        state: pr.state ?? 'open',
        merged_at: pr.mergedAt ?? null,
        updated_at: pr.updatedAt ?? '2026-08-01T00:00:00Z',
        head: {
            ref: pr.branch,
            repo: pr.headRepository === null ? null : { full_name: pr.headRepository ?? 'acme/widgets' },
        },
        base: { ref: 'main' },
        draft: false,
        html_url: `https://github.com/acme/widgets/pull/${pr.number}`,
    }));

    return {
        rest: {
            pulls: {
                list(params: { state: string }) {
                    return Promise.resolve({
                        data: data.filter(pr =>
                            params.state === 'open' ? pr.state === 'open' : pr.state === 'closed',
                        ),
                    });
                },
            },
        },
    } as unknown as GithubClient;
}

describe('findTaskPrs', () => {
    test('returns the single open PR of an ordinary task', async () => {
        const client = createClient([{ number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing' }]);

        const prs = await findTaskPrs(client, CONFIG, 'ABC-123');

        expect(prs.map(pr => pr.number)).toEqual([1]);
    });

    test('orders stack nodes bottom to top regardless of listing order', async () => {
        const client = createClient([
            { number: 3, title: '[ABC-123] Thing — UI', branch: 'abc-123-thing--s3' },
            { number: 1, title: '[ABC-123] Thing — schema', branch: 'abc-123-thing' },
            { number: 2, title: '[ABC-123] Thing — API', branch: 'abc-123-thing--s2' },
        ]);

        const prs = await findTaskPrs(client, CONFIG, 'ABC-123');

        expect(prs.map(pr => pr.number)).toEqual([1, 2, 3]);
    });

    test('ignores merged and closed PRs, and other tasks', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing' },
            { number: 2, title: '[ABC-123] Old', branch: 'abc-123-old', state: 'closed', mergedAt: '2026-07-01' },
            { number: 3, title: '[ABC-456] Other', branch: 'abc-456-other' },
        ]);

        const prs = await findTaskPrs(client, CONFIG, 'ABC-123');

        expect(prs.map(pr => pr.number)).toEqual([1]);
    });
});

describe('resolveNodePr', () => {
    test('returns null when the task has no open PR', async () => {
        const client = createClient([]);

        expect(await resolveNodePr(client, CONFIG, 'ABC-123', 'abc-123-thing')).toBeNull();
    });

    test('returns the only PR whatever branch you stand on', async () => {
        // The backwards-compatibility case: an unstacked task behaves exactly as it did before
        // stacks existed, including from an unrelated branch.
        const client = createClient([{ number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing' }]);

        const pr = await resolveNodePr(client, CONFIG, 'ABC-123', 'some-other-branch');

        expect(pr?.number).toBe(1);
    });

    test('picks the node matching the current branch', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing — schema', branch: 'abc-123-thing' },
            { number: 2, title: '[ABC-123] Thing — API', branch: 'abc-123-thing--s2' },
        ]);

        const pr = await resolveNodePr(client, CONFIG, 'ABC-123', 'abc-123-thing--s2');

        expect(pr?.number).toBe(2);
    });

    test('refuses to guess when several nodes exist and none is checked out', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing — schema', branch: 'abc-123-thing' },
            { number: 2, title: '[ABC-123] Thing — API', branch: 'abc-123-thing--s2' },
        ]);

        await expect(resolveNodePr(client, CONFIG, 'ABC-123', 'main')).rejects.toThrow(UsageError);
    });
});

describe('findAllMatchingPrs', () => {
    test('matches only pull requests whose head branch lives in the same repository', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing' },
            { number: 2, title: '[ABC-123] Thing', branch: 'abc-123-thing', headRepository: 'someone/widgets' },
            { number: 3, title: '[ABC-123] Thing', branch: 'abc-123-thing', headRepository: null },
            {
                number: 4,
                title: '[ABC-123] Thing',
                branch: 'abc-123-thing',
                state: 'closed',
                mergedAt: '2026-07-02',
                headRepository: 'someone/widgets',
            },
        ]);

        const prs = await findAllMatchingPrs(client, CONFIG, 'ABC-123');

        expect(prs.map(pr => pr.number)).toEqual([1]);
    });

    test('compares the repository name case-insensitively', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing', headRepository: 'Acme/Widgets' },
        ]);

        const prs = await findAllMatchingPrs(client, CONFIG, 'ABC-123');

        expect(prs.map(pr => pr.number)).toEqual([1]);
    });
});

describe('findBestMatchingPr', () => {
    test('chooses the same-repository pull request over a newer one from another repository', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing', updatedAt: '2026-08-01T00:00:00Z' },
            {
                number: 2,
                title: '[ABC-123] Thing',
                branch: 'abc-123-thing--v2',
                updatedAt: '2026-08-02T00:00:00Z',
                headRepository: 'someone/widgets',
            },
        ]);

        expect((await findBestMatchingPr(client, CONFIG, 'ABC-123'))?.number).toBe(1);
    });
});

describe('findMergedPr', () => {
    test('chooses the same-repository merged pull request over a later one from another repository', async () => {
        const client = createClient([
            { number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing', state: 'closed', mergedAt: '2026-07-01' },
            {
                number: 2,
                title: '[ABC-123] Thing',
                branch: 'abc-123-thing',
                state: 'closed',
                mergedAt: '2026-07-02',
                headRepository: 'someone/widgets',
            },
        ]);

        expect((await findMergedPr(client, CONFIG, 'ABC-123'))?.number).toBe(1);
    });
});

describe('findMatchingPr', () => {
    test('still resolves an unstacked task to its single PR', async () => {
        const client = createClient([{ number: 1, title: '[ABC-123] Thing', branch: 'abc-123-thing' }]);

        expect((await findMatchingPr(client, CONFIG, 'ABC-123'))?.number).toBe(1);
    });
});

describe('findOpenPrForBranch', () => {
    // The must-protect case for HLD-528: a submodule branch named the old, Linear-issue-ID way
    // (`feature/sig-519-thing`) has to be found identically to any other name — this function
    // matches on `head.ref` alone, so no naming convention or migration is involved.
    test('matches purely on head.ref, whatever the branch is named or the PR titled', async () => {
        const client = createClient([{ number: 7, title: 'Bump a dependency', branch: 'feature/sig-519-thing' }]);

        expect((await findOpenPrForBranch(client, CONFIG, 'feature/sig-519-thing'))?.number).toBe(7);
        expect(await findOpenPrForBranch(client, CONFIG, 'some-other-branch')).toBeNull();
    });

    test('does not match a pull request from another repository with the same branch name', async () => {
        const client = createClient([
            { number: 7, title: 'Bump a dependency', branch: 'feat/thing', headRepository: 'someone/widgets' },
            { number: 8, title: 'Bump a dependency', branch: 'feat/thing', headRepository: null },
        ]);

        expect(await findOpenPrForBranch(client, CONFIG, 'feat/thing')).toBeNull();
    });

    test('chooses the same-repository pull request even when one from another repository is listed first', async () => {
        const client = createClient([
            { number: 9, title: 'Bump a dependency', branch: 'feat/thing', headRepository: 'someone/widgets' },
            { number: 7, title: 'Bump a dependency', branch: 'feat/thing' },
        ]);

        expect((await findOpenPrForBranch(client, CONFIG, 'feat/thing'))?.number).toBe(7);
    });

    test('ignores a merged PR on the same branch', async () => {
        const client = createClient([
            {
                number: 7,
                title: 'Bump a dependency',
                branch: 'feature/sig-519-thing',
                state: 'closed',
                mergedAt: '2026-07-01',
            },
        ]);

        expect(await findOpenPrForBranch(client, CONFIG, 'feature/sig-519-thing')).toBeNull();
    });
});

describe('findMergedPrForBranch', () => {
    test('matches a merged PR purely on head.ref', async () => {
        const client = createClient([
            {
                number: 7,
                title: 'Bump a dependency',
                branch: 'feature/sig-519-thing',
                state: 'closed',
                mergedAt: '2026-07-01',
            },
        ]);

        expect((await findMergedPrForBranch(client, CONFIG, 'feature/sig-519-thing'))?.number).toBe(7);
        expect(await findMergedPrForBranch(client, CONFIG, 'some-other-branch')).toBeNull();
    });

    test('chooses the same-repository merged pull request over a more recent one from another repository', async () => {
        // Closed pull requests are listed most recently updated first, so the other one comes first.
        const client = createClient([
            {
                number: 9,
                title: 'Bump a dependency',
                branch: 'feat/thing',
                state: 'closed',
                mergedAt: '2026-07-02',
                headRepository: 'someone/widgets',
            },
            { number: 7, title: 'Bump a dependency', branch: 'feat/thing', state: 'closed', mergedAt: '2026-07-01' },
        ]);

        expect((await findMergedPrForBranch(client, CONFIG, 'feat/thing'))?.number).toBe(7);
    });

    test('ignores a closed-but-unmerged PR on the same branch', async () => {
        const client = createClient([
            { number: 7, title: 'Bump a dependency', branch: 'feature/sig-519-thing', state: 'closed', mergedAt: null },
        ]);

        expect(await findMergedPrForBranch(client, CONFIG, 'feature/sig-519-thing')).toBeNull();
    });
});
