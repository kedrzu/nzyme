import { expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';
import type { GitHubPR } from '@nzyme/github-cli/utils/findMatchingPr.js';
import type { PullRequestStack } from '@nzyme/github-cli/utils/stacksApi.js';

import { resolveStackBottom } from './resolveStackBottom.js';

const bottomPr = createPr(10, 'abc-123-patient-list');
const middlePr = createPr(11, 'abc-123-patient-list--s2');

test('creating a stack without the bottom title is refused before anything is created', () => {
    expect(() =>
        resolveStackBottom({ issueId: 'ABC-123', existingPrs: [bottomPr], stack: null, bottomTitle: undefined }),
    ).toThrow(UsageError);
    expect(() =>
        resolveStackBottom({ issueId: 'ABC-123', existingPrs: [bottomPr], stack: null, bottomTitle: '  ' }),
    ).toThrow(UsageError);
});

test('an existing stack needs no bottom title, and its first node is the bottom', () => {
    const stack = createStack([42, 11]);

    expect(resolveStackBottom({ issueId: 'ABC-123', existingPrs: [middlePr], stack, bottomTitle: undefined })).toBe(42);
});

test('a bottom title for a stack whose bottom already landed is refused; without one the stack proceeds', () => {
    const stack = createStack([42, 11]);
    stack.pullRequests[0] = { ...stack.pullRequests[0]!, state: 'closed', mergedAt: '2026-01-01T00:00:00Z' };

    expect(() =>
        resolveStackBottom({ issueId: 'ABC-123', existingPrs: [middlePr], stack, bottomTitle: 'Schema' }),
    ).toThrow(UsageError);
    expect(resolveStackBottom({ issueId: 'ABC-123', existingPrs: [middlePr], stack, bottomTitle: undefined })).toBe(42);
});

test('without a stack, the bottom is the lowest node index, even when invoked from a higher node', () => {
    expect(
        resolveStackBottom({
            issueId: 'ABC-123',
            existingPrs: [bottomPr, middlePr],
            stack: null,
            bottomTitle: 'Patient list schema',
        }),
    ).toBe(10);
});

function createPr(number: number, headRef: string): GitHubPR {
    return { number, head: { ref: headRef } } as unknown as GitHubPR;
}

function createStack(numbers: number[]): PullRequestStack {
    return {
        number: 7,
        base: 'main',
        open: true,
        pullRequests: numbers.map(number => ({
            number,
            state: 'open',
            draft: true,
            mergedAt: null,
            headRef: `branch-${number}`,
            headSha: 'sha',
        })),
    };
}
