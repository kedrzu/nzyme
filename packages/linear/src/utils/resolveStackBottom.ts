import chalk from 'chalk';

import { UsageError } from '@nzyme/cli-core';
import type { GitHubPR } from '@nzyme/github-cli/utils/findMatchingPr.js';
import type { PullRequestStack } from '@nzyme/github-cli/utils/stacksApi.js';

/**
 * Parameters for {@link resolveStackBottom}.
 */
export interface ResolveStackBottomParams {
    /** Task identifier, for the error message. */
    issueId: string;
    /** The task's open pull requests, ordered bottom to top, as `findTaskPrs` returns them. */
    existingPrs: readonly GitHubPR[];
    /** The stack the current node belongs to, or `null` when the task is not a stack yet. */
    stack: PullRequestStack | null;
    /** The bottom node's own logical title, given with `--bottom`. */
    bottomTitle: string | undefined;
}

/**
 * Pick the bottom node of a task's stack and check its own node title is known when the stack is about
 * to be created.
 *
 * Every stack node's title ends with its node title, and the merge reads it back from there. A lone
 * pull request has none, so turning it into a stack without `--bottom` is refused here, before any
 * branch or pull request is created.
 *
 * @returns the bottom pull request's number: the stack's first node when a stack exists (even one that
 * already landed, which only `--bottom` refuses), otherwise the first open pull request, the one with the lowest `--sN`
 * node index.
 * @__NO_SIDE_EFFECTS__
 */
export function resolveStackBottom(params: ResolveStackBottomParams): number {
    const { issueId, existingPrs, stack, bottomTitle } = params;

    if (stack) {
        const bottom = stack.pullRequests[0];
        if (bottom) {
            // A landed bottom PR (merged from the GitHub UI, say) is no longer in the stack's merge,
            // so a title given for it would never reach a commit.
            const landed = bottom.state !== 'open' || bottom.mergedAt !== null;
            if (landed && bottomTitle !== undefined) {
                throw new UsageError(
                    `The bottom pull request #${bottom.number} of ${chalk.bold(issueId)}'s stack has already landed, ` +
                        `so there is nothing to rename — drop ${chalk.cyan('--bottom')}.`,
                );
            }

            return bottom.number;
        }
    }

    if (!stack && (bottomTitle === undefined || bottomTitle.trim() === '')) {
        throw new UsageError(
            `This node turns ${chalk.bold(issueId)}'s pull request into a stack. ` +
                `Pass ${chalk.cyan('--bottom "<title>"')} to name the bottom pull request's own part of the work — ` +
                'every stack node is titled after the task, with its own node title last.',
        );
    }

    const [bottom] = existingPrs;
    if (!bottom) {
        throw new UsageError(`Task ${chalk.bold(issueId)} has no open pull request to stack on top of.`);
    }

    return bottom.number;
}
