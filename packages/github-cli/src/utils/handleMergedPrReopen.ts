import chalk from 'chalk';
import enquirer from 'enquirer';

import { UsageError } from '@nzyme/cli-core';
import type { Logger } from '@nzyme/logging/Logger.js';

import type { GithubConfig } from '../GithubConfig.js';
import { determineNextVersion } from './branchVersionHelpers.js';
import { buildTaskPrTitle } from './buildTaskPrTitle.js';
import { createBranchAndPr } from './createBranchAndPr.js';
import type { GithubClient } from './createGithubClient.js';
import { findAllMatchingPrs } from './findMatchingPr.js';
import { findReusableTaskBranch, listTaskBranches } from './listTaskBranches.js';

/**
 * Parameters for handling merged PR reopen.
 */
export interface HandleMergedPrReopenParams {
    /**
     * GitHub client instance.
     */
    githubClient: GithubClient;

    /**
     * GitHub configuration.
     */
    githubConfig: GithubConfig;

    /**
     * Issue/task ID.
     */
    issueId: string;

    /**
     * The ID the issue tracker returns for the issue now, which the new pull request's title leads
     * with. It differs from `issueId` once the issue has moved team: `issueId` may be the older ID a
     * branch or a user still carries, and it is what finds the task's earlier pull requests.
     */
    issueIdentifier: string;

    /**
     * Logger instance.
     */
    logger: Logger;

    /**
     * Issue title for PR creation.
     */
    issueTitle: string;

    /**
     * Issue description for PR creation.
     */
    issueDescription: string;

    /**
     * Issue URL for PR body.
     */
    issueUrl: string;

    /**
     * Base branch for PR creation.
     */
    baseBranch: string;

    /**
     * Optional project name for PR title.
     */
    projectName?: string;

    /**
     * Optional callback to reopen the task in the external system (e.g., Linear).
     */
    onReopenTask?: () => Promise<void>;

    /**
     * Whether nobody is available to answer a question.
     * When set, the new branch is cut without asking.
     */
    unattended?: boolean;
}

/**
 * Result of handling merged PR reopen.
 */
export interface HandleMergedPrReopenResult {
    /**
     * Whether the task was reopened and a new branch was created.
     */
    reopened: boolean;

    /**
     * The new branch name if reopened, undefined otherwise.
     */
    newBranchName?: string;
}

/**
 * Check if a task PR was merged or canceled and handle the reopen flow.
 * Prompts the user to reopen the task and creates a new versioned branch if they confirm.
 * Returns information about whether the task was reopened.
 *
 * Unattended this proceeds rather than refusing: with every pull request for the task closed, a new
 * branch is the only way the work can continue at all, and cutting one changes nothing outside git.
 * Whether the task *should* continue was decided before this point - the caller is responsible for
 * not arriving here on work that is finished.
 */
export async function handleMergedPrReopen(params: HandleMergedPrReopenParams): Promise<HandleMergedPrReopenResult> {
    const {
        githubClient,
        githubConfig,
        issueId,
        issueIdentifier,
        logger,
        issueTitle,
        issueDescription,
        issueUrl,
        baseBranch,
        projectName,
        onReopenTask,
        unattended,
    } = params;

    // Check if any PR for this task was merged or closed
    const allMatchingPrs = await findAllMatchingPrs(githubClient, githubConfig, issueId);
    const mergedPrs = allMatchingPrs.filter(pr => pr.merged_at);
    const closedPrs = allMatchingPrs.filter(pr => pr.state === 'closed' && !pr.merged_at);

    if (mergedPrs.length === 0 && closedPrs.length === 0) {
        // No merged or closed PRs, proceed normally
        return { reopened: false };
    }

    // Found merged or closed PR(s) - determine the next branch name
    const allClosedPrs = [...mergedPrs, ...closedPrs];
    const mostRecentClosedPr = allClosedPrs.toSorted((a, b) => {
        const dateA = a.merged_at || a.closed_at || '1970-01-01';
        const dateB = b.merged_at || b.closed_at || '1970-01-01';
        return new Date(dateB).getTime() - new Date(dateA).getTime();
    })[0]!;

    // Determine the status message
    const isMerged = !!mostRecentClosedPr.merged_at;
    const statusMessage = isMerged ? 'Merged' : 'Closed';
    const statusDate = mostRecentClosedPr.merged_at || mostRecentClosedPr.closed_at;

    logger.info('');
    logger.info(chalk.bold.yellow(`⚠️  Task PR Already ${statusMessage}`));
    logger.info('═'.repeat(50));
    logger.info(`📝 Task: ${chalk.bold(issueId)} - ${issueTitle}`);
    logger.info(
        `${isMerged ? '✅' : '❌'} PR #${mostRecentClosedPr.number} was ${statusMessage.toLowerCase()} at ${statusDate}`,
    );
    logger.info(`🌿 Branch: ${chalk.cyan(mostRecentClosedPr.head.ref)}`);

    // Show summary of all closed PRs if there are multiple
    if (allClosedPrs.length > 1) {
        logger.info('');
        logger.info(`📊 Found ${allClosedPrs.length} closed PR(s) for this task:`);
        for (const pr of allClosedPrs) {
            const prStatus = pr.merged_at ? chalk.green('merged') : chalk.red('closed');
            logger.info(`   • PR #${pr.number} (${chalk.cyan(pr.head.ref)}): ${prStatus}`);
        }
    }
    logger.info('');

    if (!unattended) {
        await confirmReopen(issueId, statusMessage);
    }

    // Reopen the task
    logger.info('🔄 Reopening task...');
    // Call the callback to reopen in external system if provided
    if (onReopenTask) {
        await onReopenTask();
    }

    const newBranchName = await resolveReopenBranchName({
        latestBranchName: mostRecentClosedPr.head.ref,
        prBranches: allMatchingPrs.map(pr => pr.head.ref),
    });

    logger.info(`🌿 Using versioned branch: ${chalk.cyan(newBranchName)}`);

    const prTitle = buildTaskPrTitle({
        issueId: issueIdentifier,
        issueTitle,
        projectName,
        branchName: newBranchName,
    });

    // Create new branch and PR
    const result = await createBranchAndPr({
        client: githubClient,
        config: githubConfig,
        branchName: newBranchName,
        prTitle,
        description: issueDescription,
        issueId,
        taskUrl: issueUrl,
        issueTitle,
        baseBranch,
        startPoint: `origin/${baseBranch}`,
    });

    logger.info(`✅ Created draft PR: ${chalk.blue(result.pr.title)} (#${result.pr.number})`);
    logger.info(`🔗 PR URL: ${chalk.blueBright(chalk.underline(result.pr.html_url))}`);
    logger.info(`🎉 Successfully reopened task with new version: ${chalk.cyan(newBranchName)}`);

    return {
        reopened: true,
        newBranchName,
    };
}

/**
 * Parameters for resolving the branch a reopened task continues on.
 */
export interface ResolveReopenBranchNameParams {
    /**
     * Head branch of the task's most recently merged or closed pull request.
     */
    latestBranchName: string;

    /**
     * Head branches of every pull request of the task, open and closed.
     */
    prBranches: string[];

    /**
     * Repository to inspect. Defaults to the current directory.
     */
    baseDir?: string;
}

/**
 * Pick the branch a reopened task continues on.
 *
 * When HEAD is a task branch no pull request carries - a previous run pushed it and then failed to
 * open the PR - it is reused. Otherwise the next `--vN` is returned, counting branches left in git
 * too: the PR list is a window of recent PRs, and a branch whose PR fell out of it (or whose
 * worktree is still checked out) must not be handed out again.
 */
export async function resolveReopenBranchName(params: ResolveReopenBranchNameParams): Promise<string> {
    const { latestBranchName, prBranches, baseDir } = params;

    const taskBranches = await listTaskBranches({ branchName: latestBranchName, baseDir });
    const reusable = await findReusableTaskBranch({ taskBranches, prBranches, baseDir });
    if (reusable) {
        return reusable;
    }

    return determineNextVersion(latestBranchName, [...prBranches, ...taskBranches]);
}

/**
 * Ask whether to cut a new versioned branch, failing with a diagnosis when there is no terminal.
 */
async function confirmReopen(issueId: string, statusMessage: string): Promise<void> {
    if (!process.stdin.isTTY) {
        throw new UsageError(
            `Every pull request for ${issueId} has been ${statusMessage.toLowerCase()}, and there is no terminal ` +
                `to ask whether to start a new one. Run the command yourself to continue this task.`,
        );
    }

    const { action } = await enquirer.prompt<{ action: string }>({
        type: 'select',
        name: 'action',
        message: `Task ${chalk.bold(issueId)} PR has been ${statusMessage.toLowerCase()}. What would you like to do?`,
        choices: [
            {
                name: 'reopen',
                message: chalk.green('Reopen task and create new versioned branch'),
            },
            {
                name: 'cancel',
                message: chalk.red('Cancel'),
            },
        ],
    });

    if (action === 'cancel') {
        throw new UsageError('Task switching cancelled by user');
    }
}
