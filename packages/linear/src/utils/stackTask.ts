import type { LinearClient } from '@linear/sdk';
import chalk from 'chalk';

import { UsageError } from '@nzyme/cli-core';
import type { GithubConfig } from '@nzyme/github-cli/GithubConfig.js';
import {
    buildNodeBranchName,
    extractNodeIndex,
    stripNodeSuffix,
} from '@nzyme/github-cli/utils/branchVersionHelpers.js';
import { checkUnpushedCommits } from '@nzyme/github-cli/utils/checkUnpushedCommits.js';
import { createBranchAndPr } from '@nzyme/github-cli/utils/createBranchAndPr.js';
import type { GithubClient } from '@nzyme/github-cli/utils/createGithubClient.js';
import { findTaskPrs } from '@nzyme/github-cli/utils/findMatchingPr.js';
import { getCurrentBranch } from '@nzyme/github-cli/utils/getCurrentBranch.js';
import { getGitStatusInfo } from '@nzyme/github-cli/utils/getGitStatusInfo.js';
import { upsertStackNodeTitle } from '@nzyme/github-cli/utils/stackNodeTitle.js';
import { addPrsToStack, createStack, findStackForPr } from '@nzyme/github-cli/utils/stacksApi.js';
import type { Logger } from '@nzyme/logging/Logger.js';

import { resolveStackBottom } from './resolveStackBottom.js';

/**
 * Parameters for {@link stackTask}.
 */
export interface StackTaskParams {
    /**
     * The Linear issue ID (e.g. "ABC-123") the whole stack belongs to.
     */
    issueId: string;

    /**
     * Title describing what this node contains — the new pull request's whole title.
     */
    nodeTitle: string;

    /**
     * The bottom node's own logical title, recorded in its description: the bottom pull request keeps
     * the task title on GitHub to name the stack. Required when this node creates the stack; when
     * given later it overwrites the recorded one.
     */
    bottomTitle?: string;

    /**
     * Linear client instance.
     */
    linearClient: LinearClient;

    /**
     * GitHub client instance.
     */
    githubClient: GithubClient;

    /**
     * GitHub configuration.
     */
    githubConfig: GithubConfig;

    /**
     * Logger instance.
     */
    logger: Logger;
}

/**
 * Add a node on top of the current one, turning the task's pull request into a stack.
 *
 * The stack itself is created lazily, on the first extra node: a task that never calls this keeps a
 * single ordinary pull request based on the trunk, with no stack attached to it. That is what makes
 * the split a decision you take when you reach the seam, rather than one you have to take up front
 * when you start the task and cannot yet know whether the work divides.
 *
 * The task keeps ONE Linear issue. Linear links every pull request whose branch carries the issue
 * ID, and holds the issue open until all of them have merged, so nodes need no sub-issues.
 *
 * GitHub stacks have no name of their own, so the bottom pull request keeps the task title and names
 * the stack, while every node on top is titled with its logical name alone.
 */
export async function stackTask(params: StackTaskParams): Promise<void> {
    const { issueId, nodeTitle, bottomTitle, linearClient, githubClient, githubConfig, logger } = params;

    const currentBranch = await getCurrentBranch();

    // The new node forks from the pushed tip of the current one, so anything still sitting in the
    // working tree would silently be left out of the node it belongs to. Refuse instead of guessing.
    const [statusInfo, unpushed] = await Promise.all([getGitStatusInfo(), checkUnpushedCommits()]);

    if (statusInfo.hasUncommittedChanges || unpushed.hasUnpushedCommits) {
        throw new UsageError(
            `Branch ${chalk.cyan(currentBranch)} has ${
                statusInfo.hasUncommittedChanges ? 'uncommitted changes' : 'unpushed commits'
            }. Run ${chalk.cyan('task push')} first so the new node forks from a complete parent.`,
        );
    }

    const issueData = await linearClient.issue(issueId);
    if (!issueData) {
        throw new UsageError(`Linear task ${chalk.bold(issueId)} not found`);
    }

    const existingPrs = await findTaskPrs(githubClient, githubConfig, issueId);
    if (existingPrs.length === 0) {
        throw new UsageError(
            `Task ${chalk.bold(issueId)} has no open pull request yet. ` +
                `Run ${chalk.cyan(`task ${issueId}`)} to create the first one before stacking on top of it.`,
        );
    }

    const parentPr = existingPrs.find(pr => pr.head.ref === currentBranch);
    if (!parentPr) {
        const nodes = existingPrs.map(pr => `  #${pr.number} ${pr.head.ref}`).join('\n');
        throw new UsageError(
            `Branch ${chalk.cyan(currentBranch)} is not one of ${chalk.bold(issueId)}'s pull requests:\n${nodes}\n` +
                'Check out the node you want to stack on top of first.',
        );
    }

    // Nodes are appended to the top of the stack, so the next index follows the highest one in use
    // rather than the position of the branch we happen to stand on.
    const highestNodeIndex = Math.max(...existingPrs.map(pr => extractNodeIndex(pr.head.ref)));
    const nextNodeIndex = highestNodeIndex + 1;
    const branchName = buildNodeBranchName(stripNodeSuffix(currentBranch), nextNodeIndex);

    const stack = await findStackForPr(githubClient, githubConfig, parentPr.number);
    const bottomPrNumber = resolveStackBottom({ issueId, existingPrs, stack, bottomTitle });

    if (bottomTitle !== undefined) {
        await recordBottomTitle({ githubClient, githubConfig, prNumber: bottomPrNumber, bottomTitle, logger });
    }

    logger.info(`🧱 Stacking node ${chalk.bold(nextNodeIndex.toString())} on top of ${chalk.cyan(currentBranch)}`);
    logger.info(`🌿 Creating branch: ${chalk.cyan(branchName)}`);

    const result = await createBranchAndPr({
        client: githubClient,
        config: githubConfig,
        branchName,
        prTitle: nodeTitle,
        description: issueData.description || '',
        issueId,
        taskUrl: issueData.url,
        issueTitle: issueData.title,
        baseBranch: currentBranch,
        startPoint: currentBranch,
    });

    logger.info(`✅ Created draft PR: ${chalk.blue(result.pr.title)} (#${result.pr.number})`);
    logger.info(`🔗 PR URL: ${chalk.blueBright(chalk.underline(result.pr.html_url))}`);

    if (stack) {
        const updated = await addPrsToStack(githubClient, githubConfig, stack.number, [result.pr.number]);
        logger.info(`🧱 Added to stack #${chalk.bold(stack.number.toString())} (${updated.pullRequests.length} PRs)`);
    } else {
        // First extra node: the existing pull requests plus this one become a stack, ordered bottom
        // to top — `findTaskPrs` already returns them sorted by node index, which `resolveStackBottom` relies on.
        // Anything already open for the task is folded in so a task that grew a second PR
        // by other means still ends up with one coherent stack.
        const ordered = [...existingPrs.map(pr => pr.number), result.pr.number];
        const created = await createStack(githubClient, githubConfig, ordered);
        logger.info(`🧱 Created stack #${chalk.bold(created.number.toString())} (${ordered.length} PRs)`);
    }

    logger.info(`🔗 Linear task: ${chalk.underline(issueData.url)}`);
    logger.info(
        `🎉 On node ${chalk.bold(nextNodeIndex.toString())} of ${chalk.bold(issueId)} — ${chalk.cyan(branchName)}`,
    );
}

interface RecordBottomTitleParams {
    githubClient: GithubClient;
    githubConfig: GithubConfig;
    prNumber: number;
    bottomTitle: string;
    logger: Logger;
}

async function recordBottomTitle(params: RecordBottomTitleParams): Promise<void> {
    const { githubClient, githubConfig, prNumber, bottomTitle, logger } = params;

    // Read the description fresh: anything else that manages a block in it (the submodule PR links)
    // may have rewritten it since the pull request list was fetched.
    const { data: pr } = await githubClient.rest.pulls.get({
        owner: githubConfig.owner,
        repo: githubConfig.repo,
        pull_number: prNumber,
    });

    const body = upsertStackNodeTitle(pr.body, bottomTitle);
    if (body === null) {
        return;
    }

    await githubClient.rest.pulls.update({
        owner: githubConfig.owner,
        repo: githubConfig.repo,
        pull_number: prNumber,
        body,
    });
    logger.info(`🏷️  Recorded bottom node title on #${chalk.bold(prNumber.toString())}: ${bottomTitle}`);
}
