import type { LinearClient } from '@linear/sdk';
import chalk from 'chalk';

import { UsageError } from '@nzyme/cli-core';
import type { GithubConfig } from '@nzyme/github-cli/GithubConfig.js';
import { buildTaskPrTitle } from '@nzyme/github-cli/utils/buildTaskPrTitle.js';
import { checkoutExistingBranch } from '@nzyme/github-cli/utils/checkoutExistingBranch.js';
import { createBranchAndPr } from '@nzyme/github-cli/utils/createBranchAndPr.js';
import type { GithubClient } from '@nzyme/github-cli/utils/createGithubClient.js';
import { decideUnattendedMode } from '@nzyme/github-cli/utils/decideUnattendedMode.js';
import { findTaskPrs } from '@nzyme/github-cli/utils/findMatchingPr.js';
import { applyStashedChanges, handleBranchSelection } from '@nzyme/github-cli/utils/handleBranchSelection.js';
import type { BranchSelectionResult } from '@nzyme/github-cli/utils/handleBranchSelection.js';
import { handleMergedPrReopen } from '@nzyme/github-cli/utils/handleMergedPrReopen.js';
import { resolveFreshBranchName } from '@nzyme/github-cli/utils/resolveFreshBranchName.js';
import { resolvePrSubmoduleBase } from '@nzyme/github-cli/utils/resolvePrSubmoduleBase.js';
import { resolveSubmoduleBase } from '@nzyme/github-cli/utils/resolveSubmoduleBase.js';
import { syncTaskBranch } from '@nzyme/github-cli/utils/syncTaskBranch.js';
import type { Logger } from '@nzyme/logging/Logger.js';

import type { TaskSwitchedHook } from '../cli/TaskSwitchedHook.js';
import { assertTaskTeam } from './assertTaskTeam.js';
import { handleTaskAssignment } from './handleTaskAssignment.js';
import { handleTerminalState } from './handleTerminalState.js';
import { isDelegatedToAgent } from './isDelegatedToAgent.js';
import { reopenLinearTask } from './reopenLinearTask.js';
import { runTaskSwitchedHook } from './runTaskSwitchedHook.js';
import { startTaskIfNotStarted } from './startTaskIfNotStarted.js';

/**
 * Parameters for switching to a task.
 */
export interface SwitchToTaskParams {
    /**
     * The Linear issue ID (e.g., "ABC-123").
     */
    issueId: string;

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

    /**
     * The project's base branches. The first entry is the trunk (e.g. 'main'): the default base a
     * new branch is cut from, and the only branch submodules follow — an existing pull request that
     * lands anywhere else leaves them on their pin.
     */
    baseBranches: string[];

    /**
     * Explicit base branch to create the new branch from.
     * When provided, overrides {@link baseBranches} and the new branch is cut
     * from the up-to-date remote tip of this branch instead of the default.
     */
    branch?: string;

    /**
     * Called after the task has been successfully switched to.
     * Failures are logged and never fail the switch.
     */
    onTaskSwitched?: TaskSwitchedHook;

    /**
     * 1-based stack position to check out when the task has been split into a stack.
     * Defaults to the top node, which is where work continues.
     */
    node?: number;

    /**
     * Id of the Linear agent user this process is running as, when it is running as one.
     *
     * Identity, not permission: on its own it opens nothing. It only matters for an issue that has
     * been delegated to this same agent, and it is what keeps a person running the command on such
     * an issue on the ordinary interactive path.
     */
    agentUserId?: string;

    /**
     * The caller passed `--yes`/`-y`, asking the switch not to prompt even with a terminal
     * attached. One of the three signals that together mean nobody can be asked — see
     * `decideUnattendedMode`.
     * @default false
     */
    yes?: boolean;

    /**
     * Keys of the teams whose issues may get a branch and a pull request; an issue of any other team
     * is refused (see {@link assertTaskTeam}). Absent: every team may.
     */
    teams?: readonly string[];
}

/**
 * Switch to a task by checking out existing branch or creating new branch with PR.
 * This contains the common logic used by both "task start" and "task new" commands.
 */
export async function switchToTask(params: SwitchToTaskParams): Promise<void> {
    const {
        issueId,
        linearClient,
        githubClient,
        githubConfig,
        logger,
        baseBranches,
        branch,
        onTaskSwitched,
        node,
        agentUserId,
        yes = false,
        teams,
    } = params;

    logger.info(`🔍 Looking for Linear task: ${chalk.bold(issueId)}`);

    // Get Linear issue details
    const issueData = await linearClient.issue(issueId);

    if (!issueData) {
        throw new UsageError(`Linear task ${issueId} not found`);
    }
    await assertTaskTeam({ issue: issueData, teams });

    logger.info(`📝 Found task: ${chalk.green(issueData.title)}`);

    // Three independent reasons nobody can be asked, combined in the one place the whole CLI uses:
    // the issue is delegated to the agent running this process, the caller passed `--yes`, or there
    // is no terminal to ask at. Worth a line in the log: it is the difference between two quite
    // different runs, and which of the three it was decides how a user reads the run afterwards.
    const delegated = isDelegatedToAgent(issueData.delegateId, agentUserId);
    const isTty = process.stdin.isTTY;
    const unattended = decideUnattendedMode({ delegated, yes, isTty });

    if (unattended) {
        const reason = delegated ? 'delegated to this agent' : yes ? '--yes was passed' : 'no terminal is attached';
        logger.info(`🤖 Proceeding without asking anything: ${reason}`);
    }

    /**
     * Mark the task as being worked on: move it to "In Progress" and notify the host project
     * (e.g. to rename its workspace). Called as soon as the branch is in place, because from that
     * point on the working copy IS on the task - a later failure (typically a base branch merge
     * conflict) still leaves the user on the task branch and must not skip this.
     *
     * Deliberately the same under delegation: the status write is what starting a task means here,
     * and a command that knows nothing about who invoked it must not have two contracts.
     */
    async function markTaskStarted() {
        await startTaskIfNotStarted(issueData, logger);
        await runTaskSwitchedHook(onTaskSwitched, { issueId, title: issueData.title, logger });
    }

    // Check if task is in terminal state and handle accordingly
    await handleTerminalState({ issueData, logger, unattended });

    // Handle task assignment and search for existing PRs in parallel
    logger.info(`🔍 Searching for existing GitHub PR...`);
    const [, openPrs] = await Promise.all([
        handleTaskAssignment({ linearClient, issueData, logger, unattended }),
        findTaskPrs(githubClient, githubConfig, issueId),
    ]);

    // A task normally has one PR. Once it has been split into a stack it has one per node, and the
    // switch has to say which node it lands on: the top by default, because that is where work
    // continues, or an explicit position when hopping down the stack to amend a lower node.
    const existingPr = selectNode(openPrs, node, issueId, logger);

    // The PR's base is what the main repository syncs with, but the submodules follow only the
    // trunk, and only when the PR (or its whole stack) lands there — see `resolveSubmoduleBase`.
    const trunk = baseBranches[0];
    if (!trunk) {
        throw new UsageError('No base branches configured');
    }

    if (existingPr) {
        // Checkout existing PR branch
        logger.info(`✅ Found existing PR: ${chalk.blue(existingPr.title)} (#${existingPr.number})`);
        logger.info(`🔄 Checking out branch: ${chalk.cyan(existingPr.head.ref)}`);

        const submoduleBase = await resolvePrSubmoduleBase({ githubClient, githubConfig, pr: existingPr, trunk });

        // The main repository alone: its submodules are checked out by `syncTaskBranch` below.
        await checkoutExistingBranch({ branchName: existingPr.head.ref, taskId: issueId, logger, unattended });

        // The branch is checked out - we are on the task now, even if the sync below conflicts.
        await markTaskStarted();

        // Uses the same pipeline as "task refresh" so conflicts are detected and reported
        // identically in both commands.
        await syncTaskBranch({
            branch: existingPr.head.ref,
            baseBranch: existingPr.base.ref,
            submoduleBase,
            unattended,
            githubClient,
            githubConfig,
            logger,
        });

        logger.info(`🎉 Successfully checked out existing branch for ${chalk.bold(issueId)}`);
    } else {
        // No open PR found - check if there's a merged PR and handle reopen flow
        logger.info(`📝 No open PR found. Checking for merged PRs...`);

        // Branch from the explicitly requested branch, otherwise the default base (e.g. main).
        const selectedBaseBranch = branch ?? trunk;

        // Get project information for PR title
        const project = await issueData.project;
        const projectName = project?.name || '';

        // A brand-new pull request is in no stack, so it lands on the base it is opened against.
        const submoduleBase = resolveSubmoduleBase({ landingTrunk: selectedBaseBranch, trunk });

        // Stash uncommitted changes and fetch the base before either branch below is cut from it.
        // Done ahead of the reopen check too: a reopened task's new branch is synced as well, and
        // the sync commits every pending change of the main repository.
        const branchResult: BranchSelectionResult = await handleBranchSelection({
            branch: selectedBaseBranch,
            taskId: issueId,
            logger,
        });

        try {
            // Check for merged PRs and handle reopen flow
            const reopenResult = await handleMergedPrReopen({
                githubClient,
                githubConfig,
                issueId,
                issueIdentifier: issueData.identifier,
                logger,
                issueTitle: issueData.title,
                issueDescription: issueData.description || '',
                issueUrl: issueData.url,
                baseBranch: selectedBaseBranch,
                projectName,
                unattended,
                // Not gated on `unattended`: delegation answers the questions that would block the
                // run, it does not give the command a second contract. Reopening moves the issue to
                // "In Progress" exactly as the ordinary start does, for whoever runs it.
                onReopenTask: async () => {
                    await reopenLinearTask(linearClient, issueId, logger);
                },
            });

            if (reopenResult.newBranchName) {
                // Reopening already put the task into a working state, so only notify the host project.
                await runTaskSwitchedHook(onTaskSwitched, { issueId, title: issueData.title, logger });

                await syncTaskBranch({
                    branch: reopenResult.newBranchName,
                    baseBranch: selectedBaseBranch,
                    submoduleBase,
                    unattended,
                    githubClient,
                    githubConfig,
                    logger,
                });

                logger.info(`🔗 Linear task: ${chalk.underline(issueData.url)}`);
                return;
            }

            // No merged PR found - create new branch and PR
            logger.info(`📝 Creating new branch and draft PR...`);

            const plainBranchName =
                issueData.branchName ||
                `${issueId.toLowerCase()}-${issueData.title
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, '-')
                    .replace(/-+/g, '-')
                    .slice(0, 50)}`;

            const branchName = await resolveFreshBranchName({ branchName: plainBranchName });
            // Titled with the ID Linear returns: `issueId` may be an older ID of an issue that has since
            // moved team, and the title has to name the team it is in now.
            const prTitle = buildTaskPrTitle({
                issueId: issueData.identifier,
                issueTitle: issueData.title,
                projectName,
                branchName,
            });

            logger.info(`🌿 Creating branch: ${chalk.cyan(branchName)}`);

            const result = await createBranchAndPr({
                client: githubClient,
                config: githubConfig,
                branchName,
                prTitle,
                description: issueData.description || '',
                issueId,
                taskUrl: issueData.url,
                issueTitle: issueData.title,
                baseBranch: branchResult.selectedBaseBranch,
                startPoint: branchResult.startPoint,
            });

            logger.info(`✅ Created draft PR: ${chalk.blue(result.pr.title)} (#${result.pr.number})`);
            logger.info(`🔗 PR URL: ${chalk.blueBright(chalk.underline(result.pr.html_url))}`);

            // Deferred until the branch and PR have been created so we don't transition the Linear
            // state when the user cancels or an earlier step throws - but not past the sync below:
            // the branch exists now, so we are on the task even if the sync fails.
            await markTaskStarted();

            // Puts the new pull request on the latest submodules, so its checks run against them.
            await syncTaskBranch({
                branch: branchName,
                baseBranch: selectedBaseBranch,
                submoduleBase,
                unattended,
                githubClient,
                githubConfig,
                logger,
            });

            logger.info(`🎉 Successfully created and checked out new branch for ${chalk.bold(issueId)}`);
        } finally {
            // Only after the sync, which would otherwise commit the user's changes into the branch -
            // and also when anything above threw, so they are never left behind on the stash.
            // Absent when nothing was stashed, and when the entry could not be re-identified - then
            // it stays on the shared stack and handleBranchSelection has already said how to recover it.
            if (branchResult.stash) {
                await applyStashedChanges(branchResult.stash, logger);
            }
        }
    }

    // Show task URL for reference
    logger.info(`🔗 Linear task: ${chalk.underline(issueData.url)}`);
}

/**
 * Pick which of a task's open pull requests to check out.
 *
 * With zero or one PR this is the answer it has always been, so an unstacked task behaves exactly as
 * before. With several, the stack is printed — knowing where you landed matters when a task spans
 * more than one PR — and `node` selects a position, defaulting to the top.
 */
function selectNode(
    openPrs: Awaited<ReturnType<typeof findTaskPrs>>,
    node: number | undefined,
    issueId: string,
    logger: Logger,
): Awaited<ReturnType<typeof findTaskPrs>>[number] | null {
    if (openPrs.length <= 1) {
        return openPrs[0] ?? null;
    }

    logger.info(`🧱 Task ${chalk.bold(issueId)} is a stack of ${chalk.bold(openPrs.length.toString())} PRs:`);
    openPrs.forEach((pr, index) => {
        logger.info(`   ${index + 1}. ${chalk.cyan(pr.head.ref)} ${chalk.gray(`(#${pr.number})`)} → ${pr.base.ref}`);
    });

    if (node === undefined) {
        return openPrs[openPrs.length - 1]!;
    }

    const selected = openPrs[node - 1];
    if (!selected) {
        throw new UsageError(`Task ${issueId} has ${openPrs.length} nodes — ${node} is not one of them.`);
    }

    return selected;
}
