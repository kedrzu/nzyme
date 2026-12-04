import chalk from 'chalk';

import { UsageError } from '@nzyme/cli-core';
import { extractNodeIndex } from '@nzyme/github-cli/utils/branchVersionHelpers.js';
import type { GitHubPR } from '@nzyme/github-cli/utils/findMatchingPr.js';
import type { PullRequestStack } from '@nzyme/github-cli/utils/stacksApi.js';

/**
 * Parameters for {@link resolveStackBottom}.
 */
export interface ResolveStackBottomParams {
    /** Task identifier, for the error message. */
    issueId: string;
    /** The task's open pull requests, in any order. */
    existingPrs: readonly GitHubPR[];
    /** The stack the current node belongs to, or `null` when the task is not a stack yet. */
    stack: PullRequestStack | null;
    /** The bottom node's own logical title, given with `--bottom`. */
    bottomTitle: string | undefined;
}

/**
 * Pick the bottom node of a task's stack — the pull request that keeps the task title on GitHub and
 * so names the stack — and check its own logical title is known when the stack is about to be created.
 *
 * Nodes stacked on top are titled with their logical name only; the bottom one's name is recorded in
 * its description instead, and the merge needs it for that node's commit title. Turning a lone pull
 * request into a stack is the one moment nothing has recorded it yet, so a missing `--bottom` is
 * refused here, before any branch or pull request is created.
 *
 * @returns the bottom pull request's number: the stack's first node when a stack exists (even one that
 * already landed, which only `--bottom` refuses), otherwise the open pull request with the lowest `--sN`
 * node index.
 * @__NO_SIDE_EFFECTS__
 */
export function resolveStackBottom(params: ResolveStackBottomParams): number {
    const { issueId, existingPrs, stack, bottomTitle } = params;

    if (stack) {
        const bottom = stack.pullRequests[0];
        if (bottom) {
            // A landed bottom PR (merged from the GitHub UI, say) is no longer in the stack's merge,
            // so a title recorded on it would never reach a commit.
            const landed = bottom.state !== 'open' || bottom.mergedAt !== null;
            if (landed && bottomTitle !== undefined) {
                throw new UsageError(
                    `The bottom pull request #${bottom.number} of ${chalk.bold(issueId)}'s stack has already landed, ` +
                        `so there is nothing to name — drop ${chalk.cyan('--bottom')}.`,
                );
            }

            return bottom.number;
        }
    }

    if (!stack && (bottomTitle === undefined || bottomTitle.trim() === '')) {
        throw new UsageError(
            `This node turns ${chalk.bold(issueId)}'s pull request into a stack. ` +
                `Pass ${chalk.cyan('--bottom "<title>"')} to name the bottom pull request's own part of the work — ` +
                'it keeps the task title on GitHub, and this title becomes its commit title at merge.',
        );
    }

    const [bottom] = existingPrs.toSorted((a, b) => extractNodeIndex(a.head.ref) - extractNodeIndex(b.head.ref));
    if (!bottom) {
        throw new UsageError(`Task ${chalk.bold(issueId)} has no open pull request to stack on top of.`);
    }

    return bottom.number;
}
