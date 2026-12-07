import { expect, test } from 'bun:test';

import { createTestLogger } from '@nzyme/logging';

import type { GithubConfig } from '../GithubConfig.js';
import type { TaskTitleSource } from './TaskTitleSource.js';
import type { GithubClient } from './createGithubClient.js';
import type { RetitleTaskPr } from './retitleTaskPrs.js';
import { retitleTaskPrs } from './retitleTaskPrs.js';

const GITHUB_CONFIG: GithubConfig = { owner: 'acme', repo: 'main', token: 'ghp_test' };
const TASK: TaskTitleSource = { identifier: 'ABC-1', title: 'Patient list', projectName: 'Doctor app' };

test('every stack node takes the task title and project the tracker has now, keeping its node title', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patient table [Web] — Schema', head: { ref: 'abc-1-patient-list' } },
        { number: 2, title: '[ABC-1] Patient table [Web] — Endpoint', head: { ref: 'abc-1-patient-list--s2' } },
    ];

    expect(await retitle(prs, true)).toEqual([
        { pull_number: 1, title: '[ABC-1] Patient list [Doctor app] — Schema' },
        { pull_number: 2, title: '[ABC-1] Patient list [Doctor app] — Endpoint' },
    ]);
});

test('a pull request already carrying its title is not updated', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patient list [Doctor app] — Schema', head: { ref: 'abc-1-patient-list' } },
        { number: 2, title: '[ABC-1] Patient table [Doctor app] — Endpoint', head: { ref: 'abc-1-patient-list--s2' } },
    ];

    expect(await retitle(prs, true)).toEqual([
        { pull_number: 2, title: '[ABC-1] Patient list [Doctor app] — Endpoint' },
    ]);
});

test('a node title is read after the last separator when the old task title contained one', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patients — list [Web] — Schema', head: { ref: 'abc-1-patient-list' } },
    ];

    expect(await retitle(prs, true)).toEqual([{ pull_number: 1, title: '[ABC-1] Patient list [Doctor app] — Schema' }]);
});

test('a later version of the task carries its version in every node title', async () => {
    const prs: RetitleTaskPr[] = [
        {
            number: 2,
            title: '[ABC-1] Patient list [Doctor app] — Endpoint',
            head: { ref: 'abc-1-patient-list--v2--s2' },
        },
    ];

    expect(await retitle(prs, true)).toEqual([
        { pull_number: 2, title: '[ABC-1] Patient list (v2) [Doctor app] — Endpoint' },
    ]);
});

test('a lone pull request takes the task title with no node title, even when the old one had a dash', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patients — old name [Web]', head: { ref: 'abc-1-patient-list' } },
    ];

    expect(await retitle(prs, false)).toEqual([{ pull_number: 1, title: '[ABC-1] Patient list [Doctor app]' }]);
});

test('a pull request on a branch named after an old task ID takes the ID the tracker has now', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patient list [Doctor app] — Schema', head: { ref: 'abc-1-patient-list' } },
    ];

    expect(await retitle(prs, true, { ...TASK, identifier: 'XYZ-7' })).toEqual([
        { pull_number: 1, title: '[XYZ-7] Patient list [Doctor app] — Schema' },
    ]);
});

test('a task that moved team is titled with the ID the tracker gives it now, not the one its branch carries', async () => {
    const prs: RetitleTaskPr[] = [
        { number: 1, title: '[ABC-1] Patient list [Doctor app]', head: { ref: 'abc-1-patient-list' } },
    ];

    expect(await retitle(prs, false, { ...TASK, identifier: 'XYZ-7' })).toEqual([
        { pull_number: 1, title: '[XYZ-7] Patient list [Doctor app]' },
    ]);
});

test('a stack node without a node title is refused', async () => {
    const prs: RetitleTaskPr[] = [{ number: 1, title: '[ABC-1] Patient list', head: { ref: 'abc-1-patient-list' } }];

    await expect(retitle(prs, true)).rejects.toThrow('has no node title');
});

/**
 * A pull-request title update the fake client received.
 */
interface TitleUpdate {
    pull_number: number;
    title: string;
}

/**
 * Run {@link retitleTaskPrs} for `task` (`ABC-1` by default) against a client that only records title updates.
 */
async function retitle(prs: RetitleTaskPr[], stacked: boolean, task = TASK): Promise<TitleUpdate[]> {
    const updates: TitleUpdate[] = [];
    const client = {
        rest: {
            pulls: {
                update: (params: TitleUpdate) => {
                    updates.push({ pull_number: params.pull_number, title: params.title });
                    return Promise.resolve({ data: {} });
                },
            },
        },
    } as unknown as GithubClient;

    await retitleTaskPrs({
        githubClient: client,
        githubConfig: GITHUB_CONFIG,
        task,
        prs,
        stacked,
        logger: createTestLogger('retitleTaskPrs').logger,
    });

    return updates;
}
