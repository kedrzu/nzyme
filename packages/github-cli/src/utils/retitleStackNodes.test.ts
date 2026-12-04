import { expect, test } from 'bun:test';

import { createTestLogger } from '@nzyme/logging';

import type { GithubConfig } from '../GithubConfig.js';
import type { GithubClient } from './createGithubClient.js';
import type { RetitleStackNode, RetitleStackNodesTask } from './retitleStackNodes.js';
import { retitleStackNodes } from './retitleStackNodes.js';
import { upsertStackNodeTitle } from './stackNodeTitle.js';

const GITHUB_CONFIG: GithubConfig = { owner: 'acme', repo: 'main', token: 'ghp_test' };
const TASK: RetitleStackNodesTask = { title: 'Patient list', projectName: 'Doctor app' };

test('every node gets the full task title: the bottom from its description block, the rest from their own', async () => {
    const nodes: RetitleStackNode[] = [
        {
            number: 1,
            title: '[ABC-1] Patient list [Doctor app]',
            body: upsertStackNodeTitle('Description', 'Schema'),
            head: { ref: 'abc-1-patient-list' },
        },
        { number: 2, title: 'Endpoint', body: null, head: { ref: 'abc-1-patient-list--s2' } },
    ];

    const updates = await retitle(nodes);

    expect(updates).toEqual([
        { pull_number: 1, title: '[ABC-1] Patient list — Schema [Doctor app]' },
        { pull_number: 2, title: '[ABC-1] Patient list — Endpoint [Doctor app]' },
    ]);
});

test('a bottom node without a logical title keeps the plain task title', async () => {
    const nodes: RetitleStackNode[] = [
        { number: 1, title: 'Old title', body: 'No block here', head: { ref: 'abc-1-patient-list' } },
        { number: 2, title: 'Endpoint', body: null, head: { ref: 'abc-1-patient-list--s2' } },
    ];

    const updates = await retitle(nodes);

    expect(updates[0]).toEqual({ pull_number: 1, title: '[ABC-1] Patient list [Doctor app]' });
});

test('a node above the bottom already carrying a full title is left alone', async () => {
    const nodes: RetitleStackNode[] = [
        { number: 1, title: '[ABC-1] Patient list [Doctor app]', body: null, head: { ref: 'abc-1-patient-list' } },
        {
            number: 2,
            title: '[ABC-1] Patient list — Endpoint [Doctor app]',
            body: null,
            head: { ref: 'abc-1-patient-list--s2' },
        },
    ];

    expect(await retitle(nodes)).toEqual([]);
});

test('a second run over the retitled stack updates nothing', async () => {
    const nodes: RetitleStackNode[] = [
        {
            number: 1,
            title: '[ABC-1] Patient list [Doctor app]',
            body: upsertStackNodeTitle(null, 'Schema'),
            head: { ref: 'abc-1-patient-list' },
        },
        { number: 2, title: 'Endpoint', body: null, head: { ref: 'abc-1-patient-list--s2' } },
    ];

    const firstRun = await retitle(nodes);
    const retitled = nodes.map(node => ({
        ...node,
        title: firstRun.find(update => update.pull_number === node.number)?.title ?? node.title,
    }));

    expect(firstRun).toHaveLength(2);
    expect(await retitle(retitled)).toEqual([]);
});

test('a later version of the task carries its version in every node title', async () => {
    const nodes: RetitleStackNode[] = [
        {
            number: 1,
            title: '[ABC-1] Patient list (v2) [Doctor app]',
            body: null,
            head: { ref: 'abc-1-patient-list--v2' },
        },
        { number: 2, title: 'Endpoint', body: null, head: { ref: 'abc-1-patient-list--v2--s2' } },
    ];

    expect(await retitle(nodes)).toEqual([
        { pull_number: 2, title: '[ABC-1] Patient list (v2) — Endpoint [Doctor app]' },
    ]);
});

// The bottom landed on its own (merged from the GitHub UI), so the lowest open node is an upper one:
// its title is its logical name, never the task title it would get if it were taken for the bottom.
test('after the bottom node landed, the lowest open node is retitled from its own title', async () => {
    const nodes: RetitleStackNode[] = [
        { number: 2, title: 'Endpoint', body: null, head: { ref: 'abc-1-patient-list--s2' } },
        { number: 3, title: 'List page', body: null, head: { ref: 'abc-1-patient-list--s3' } },
    ];

    expect(await retitle(nodes, 1)).toEqual([
        { pull_number: 2, title: '[ABC-1] Patient list — Endpoint [Doctor app]' },
        { pull_number: 3, title: '[ABC-1] Patient list — List page [Doctor app]' },
    ]);
});

test('a node above the bottom titled in the earlier `[ID][Project] Task — Node` format is left alone', async () => {
    const nodes: RetitleStackNode[] = [
        { number: 1, title: '[ABC-1] Patient list [Doctor app]', body: null, head: { ref: 'abc-1-patient-list' } },
        {
            number: 2,
            title: '[ABC-1][Doctor app] Patient list — Endpoint',
            body: null,
            head: { ref: 'abc-1-patient-list--s2' },
        },
    ];

    expect(await retitle(nodes)).toEqual([]);
});

/**
 * A pull-request title update the fake client received.
 */
interface TitleUpdate {
    pull_number: number;
    title: string;
}

/**
 * Run {@link retitleStackNodes} for `ABC-1`, whose stack's bottom pull request is `bottomPrNumber`, against
 * a client that only records title updates.
 */
async function retitle(nodes: RetitleStackNode[], bottomPrNumber = 1): Promise<TitleUpdate[]> {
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

    await retitleStackNodes({
        githubClient: client,
        githubConfig: GITHUB_CONFIG,
        issueId: 'ABC-1',
        task: TASK,
        nodes,
        bottomPrNumber,
        logger: createTestLogger('retitleStackNodes').logger,
    });

    return updates;
}
