import chalk from 'chalk';
import enquirer from 'enquirer';
import { simpleGit } from 'simple-git';

import { UsageError } from '@nzyme/cli-core';
import type { Logger } from '@nzyme/logging/Logger.js';
import { waitFor } from '@nzyme/utils/waitFor.js';
import { withTimeout } from '@nzyme/utils/withTimeout.js';

import type { GithubConfig } from '../GithubConfig.js';
import { assertSubmoduleReady } from './assertSubmoduleReady.js';
import type { TaskTitleSource } from './buildTaskPrTitle.js';
import { cascadeStack } from './cascadeStack.js';
import { convertPrToReady } from './convertPrToReady.js';
import { ensureLocalBranch } from './ensureLocalBranch.js';
import type { GithubClient } from './createGithubClient.js';
import { countUnresolvedReviewThreads } from './countUnresolvedReviewThreads.js';
import type { GitHubPR } from './findMatchingPr.js';
import { findMergedPr, findMergedPrForBranch, findOpenPrForBranch, findTaskPrs } from './findMatchingPr.js';
import { getCurrentBranch } from './getCurrentBranch.js';
import { getSubmoduleGithubConfig } from './getSubmoduleGithubConfig.js';
import type { SubmoduleInfo } from './getSubmoduleInfo.js';
import { getSubmoduleInfo } from './getSubmoduleInfo.js';
import { mergePullRequestSquash } from './mergePullRequestSquash.js';
import { orderStackNodes } from './orderStackNodes.js';
import { parkSubmoduleOnBase } from './parkSubmoduleOnBase.js';
import { refreshMainAfterSubmoduleMerge } from './refreshMainAfterSubmoduleMerge.js';
import { describeSubmodulePin, resolveSubmoduleBase } from './resolveSubmoduleBase.js';
import { resolveSubmoduleCurrentBranch } from './resolveSubmoduleCurrentBranch.js';
import { retitleTaskPrs } from './retitleTaskPrs.js';
import { readNodeTitle } from './stackNodeTitle.js';
import type { MergeAsyncResult, PullRequestStack, StackPullRequest } from './stacksApi.js';
import { findStackForPr, getMergeAsyncStatus, mergeStackAsync } from './stacksApi.js';
import { waitForRequiredChecks } from './waitForRequiredChecks.js';

/**
 * Parameters for {@link mergeTaskPrs}.
 */
export interface MergeTaskPrsParams {
    /**
     * GitHub client.
     */
    githubClient: GithubClient;

    /**
     * GitHub configuration for the main repository.
     */
    githubConfig: GithubConfig;

    /**
     * Issue/task ID used to find the matching PRs.
     */
    issueId: string;

    /**
     * The project's trunk (e.g. 'main'): the only branch submodules follow. A task whose pull request
     * (or stack) lands anywhere else leaves every submodule on its pin — see `resolveSubmoduleBase` —
     * and its main repository is refreshed with the branch it lands on instead of the trunk.
     */
    baseBranch: string;

    /**
     * Load the task being merged, as its tracker (Linear) records it, or `undefined` when the tracker
     * does not know the task's ID (a Sentry short ID, say). Called after the confirmation: every pull
     * request is retitled from it before it lands, because each squash commit is titled from its pull
     * request — see `retitleTaskPrs`. A stack whose task is unknown is refused before anything lands;
     * a lone pull request merges with the title it has. Without a loader nothing is retitled.
     */
    loadTask?: () => Promise<TaskTitleSource | undefined>;

    /**
     * Logger instance.
     */
    logger: Logger;

    /**
     * Skip the interactive confirmation and draft-conversion prompts.
     */
    autoYes: boolean;

    /**
     * Poll interval for required-check waiting, in milliseconds.
     */
    checkPollIntervalMs?: number;

    /**
     * Timeout for required-check waiting, in milliseconds.
     */
    checkPollTimeoutMs?: number;
}

/**
 * A submodule that participates in the current task (has an open or already-merged PR).
 */
interface SubmoduleTarget {
    name: string;
    path: string;
    config: GithubConfig;
    /**
     * The open PR to squash-merge in this run, if any.
     */
    openPr: GitHubPR | null;
}

/**
 * Squash-merge the current task's PRs, submodules first.
 *
 * Submodules must merge before the main repository: a squash merge rewrites the submodule's base
 * branch, so the main repo's gitlinks must then be re-pointed at the merged commits (via
 * {@link refreshMainAfterSubmoduleMerge}) before the main PR is merged — otherwise the merged main
 * branch would reference orphaned submodule commits.
 *
 * Resume-safe: a submodule whose PR was already merged in a prior (partial) run is still refreshed,
 * and a task whose main PR is already merged exits cleanly.
 *
 * Run it from any node of a stack. The local half of the merge has to happen on the bottom node —
 * that is the node this refreshes, and the merge is gated on the commit the refresh produces — so it
 * checks that node out itself. Returning the user to where they started belongs to the caller, which
 * is the only layer that knows they are a user rather than a script.
 */
export async function mergeTaskPrs(params: MergeTaskPrsParams): Promise<void> {
    const {
        githubClient,
        githubConfig,
        issueId,
        baseBranch,
        loadTask,
        logger,
        autoYes,
        checkPollIntervalMs,
        checkPollTimeoutMs,
    } = params;

    // Capture the branch we start on so we can confirm we stay on it (no local switch — see below).
    const currentBranch = await getCurrentBranch();

    // === Discover the main PR(s) first (guard before touching anything) ===
    const mainPrs = await findTaskPrs(githubClient, githubConfig, issueId);
    if (mainPrs.length === 0) {
        const mergedMainPr = await findMergedPr(githubClient, githubConfig, issueId);
        if (mergedMainPr) {
            logger.info(
                `✅ Main PR ${chalk.gray(`#${mergedMainPr.number}`)} for ${chalk.bold(issueId)} is already merged — nothing to do.`,
            );
            return;
        }
        throw new UsageError(`No open GitHub PR found for task ${chalk.bold(issueId)} in the main repository.`);
    }

    // A task with several open PRs is a stack; GitHub's own stack record is what orders it, because
    // it is the thing that decides how the merge cascades. Several PRs with no stack behind them is
    // not something to guess at, and `orderStackNodes` refuses rather than guessing.
    const stack = await findStackForPr(githubClient, githubConfig, mainPrs[0]!.number);
    const stackNodes = orderStackNodes({ prs: mainPrs, stack, issueId });
    if (stackNodes) {
        assertStackNodesNamed(stackNodes);
    }

    const mainPr = stackNodes ? stackNodes[stackNodes.length - 1]! : mainPrs[0]!;
    const bottomNode = stackNodes?.[0];

    // A stack lands where its record says, a lone pull request on its own base. That branch is what
    // the main repository is refreshed with — a hotfix into `release` refreshed with the trunk would
    // carry all of it, submodule pins included, into the squash that lands on `release` — and
    // submodules are merged and re-pointed only when it is the trunk.
    const landingTrunk = stack?.base ?? mainPr.base.ref;
    const submoduleBase = resolveSubmoduleBase({ landingTrunk, trunk: baseBranch });
    const followsTrunk = submoduleBase.kind === 'trunk';
    if (submoduleBase.kind === 'pin') {
        logger.info(describeSubmodulePin(submoduleBase));
    }

    // === Guard: nothing moves while there is uncommitted work ===
    // The local half of a merge all happens on the checked-out branch — the base-branch refresh, the
    // gitlink re-point, the restack — and moving to the bottom node would carry a dirty tree onto it.
    // This refuses rather than committing for you: a merge is not the moment to invent a commit, and
    // an auto-commit here is exactly how a submodule pointer lands on the wrong node.
    await assertMainRepoClean(logger);

    // The merge runs against already-pushed commits, so a submodule that is dirty, unpushed, or
    // parked on a non-base branch with no open pull request would either be silently left out of the
    // merged result or let `main` merge while that submodule's own PR stays open — the orphaned-
    // gitlink shape the module header warns about. `assertSubmoduleReady` throws for both and
    // performs no mutation of its own, which is why it is safe to run here, before anything moves;
    // a submodule whose PR already merged is reported rather than acted on — parking it happens
    // below, once the bottom-node checkout gives the resulting gitlink change somewhere to land.
    // A pinned submodule is not judged at all: the clean main repository above already proves it
    // sits on its gitlink, and nothing below touches it.
    const submodulesToPark = followsTrunk
        ? await assertSubmodulesReady({ githubClient, githubConfig, trunk: baseBranch, logger })
        : [];

    // === Move to the bottom node, which is where the local half of the merge has to happen ===
    // The refresh below merges the base branch into the checked-out branch (and re-points submodule
    // gitlinks), and the commit that produces is what the bottom node's check gate waits for.
    // Standing anywhere else would land the base merge inside another node's own diff and then wait
    // out the timeout for a commit the bottom node never gets. Which node the user happens to be on
    // is not their problem to solve, so this goes there itself; the caller puts them back afterwards.
    if (bottomNode && currentBranch !== bottomNode.head.ref) {
        await checkoutBottomNode(bottomNode.head.ref, landingTrunk, logger);
    }

    // === Park submodules whose work already landed elsewhere back on their base branch ===
    // Deferred from the guard above to here, where a changed gitlink has somewhere to land.
    for (const submodule of submodulesToPark) {
        const git = simpleGit({ baseDir: submodule.path, config: ['submodule.recurse=false'] });
        await parkSubmoduleOnBase({ git, baseBranch, logger, repoDisplayName: submodule.name });
    }

    // === Discover task submodules (open or already-merged PRs) ===
    // After the checkout (and any parking above): this reads the live working tree, so on any other
    // node it would describe the wrong node's submodule pins. None while pinned: whatever branch a
    // pin sits on — nzyme's `release` with its own open pull request, say — is not this task's.
    const submoduleTargets = followsTrunk
        ? await discoverSubmoduleTargets(githubClient, githubConfig, baseBranch, logger)
        : [];

    // === Guard: a stacked task keeps its submodule work in the bottom node ===
    // Everything above the bottom is squashed against a base that already carries the merged
    // submodule commit, so a gitlink moved higher up would be squashed as a revert of it.
    if (stackNodes && submoduleTargets.length > 0) {
        await assertSubmodulesOnlyInBottomNode({
            branches: stackNodes.map(node => node.head.ref),
            submodulePaths: submoduleTargets.map(target => target.path),
            logger,
        });
    }

    if (stackNodes) {
        logger.info('');
        logger.info(
            `🧱 Stack #${chalk.bold(stack!.number.toString())}: ${chalk.bold(stackNodes.length.toString())} PRs ` +
                `landing on ${chalk.cyan(stack!.base)} (bottom → top)`,
        );
        stackNodes.forEach((node, index) => {
            logger.info(
                `   ${index + 1}. ${chalk.cyan(node.head.ref)} ${chalk.gray(`#${node.number}`)}` +
                    (node.draft ? chalk.yellow(' (draft)') : ''),
            );
        });
    }

    // === Confirmation summary ===
    // When there is nothing to inspect (no unresolved comments) the merge proceeds non-interactively,
    // including auto-converting any draft PR — we still wait for required checks before each merge.
    await confirmMerge({
        githubClient,
        mainConfig: githubConfig,
        mainPrs: stackNodes ?? [mainPr],
        submoduleTargets,
        autoYes,
        logger,
    });

    // === Give every pull request the task's current title before anything lands ===
    // GitHub titles each squash commit from its pull request's title, and a stack takes no per-node
    // commit title, so the title has to be right on GitHub when it lands. It goes first, right after the
    // confirmation and before any merge or push: a retitle fires the pull request's `edited` event, and
    // the gitlink refresh and restack pushed after it re-trigger the checks the merge waits on.
    if (loadTask) {
        const task = await loadTask();
        if (task) {
            await retitleTaskPrs({
                githubClient,
                githubConfig,
                issueId,
                task,
                prs: stackNodes ?? [mainPr],
                stacked: stackNodes !== null,
                logger,
            });
        } else if (stackNodes) {
            throw new UsageError(
                `The tracker does not know task ${chalk.bold(issueId)}, so its stack cannot be titled — nothing was merged.`,
            );
        } else {
            logger.warn(
                `⚠️  The tracker does not know task ${chalk.bold(issueId)} — PR #${mainPr.number} lands with its current title.`,
            );
        }
    }

    // === Merge submodule PRs first (in discovery order) ===
    for (const target of submoduleTargets) {
        if (!target.openPr) {
            continue;
        }

        logger.info('');
        logger.info(
            `🔀 Merging submodule ${chalk.magenta(target.name)} PR ${chalk.gray(`#${target.openPr.number}`)}...`,
        );

        // GitHub refuses the plain merge endpoint for a pull request kept in a stack. Merging the
        // pinned node through merge-async lands it and every open node below it — exactly what the
        // pin contains; nodes above it are not pinned and stay open.
        const { stack: submoduleStack, nodes: landingNodes } = await resolveSubmoduleLanding({
            githubClient,
            config: target.config,
            openPr: target.openPr,
        });

        // Every node that lands leaves draft, not only the pinned one: GitHub refuses the whole stack
        // merge while any node in it is still a draft, and lands none of it.
        for (const node of landingNodes) {
            await ensureNotDraft({
                githubClient,
                config: target.config,
                prNumber: node.number,
                isDraft: node.draft,
                label: `Submodule ${target.name} ${chalk.cyan(node.headRef)}`,
                autoYes: true,
                logger,
            });
        }

        await waitForRequiredChecks({
            client: githubClient,
            config: target.config,
            prs: landingNodes.map(node => ({ number: node.number, label: `${target.name} ${node.headRef}` })),
            logger,
            intervalMs: checkPollIntervalMs,
            timeoutMs: checkPollTimeoutMs,
        });

        if (submoduleStack) {
            const submitted = await mergeStackAsync(
                githubClient,
                target.config,
                target.openPr.number,
                target.openPr.head.sha,
            );
            await waitForStackMerge({
                githubClient,
                githubConfig: target.config,
                prNumber: target.openPr.number,
                submitted,
                nodeCount: landingNodes.length,
                logger,
                intervalMs: checkPollIntervalMs,
                timeoutMs: checkPollTimeoutMs,
            });
            logger.info(
                `   ${chalk.green('✓')} Squash-merged ${chalk.bold(landingNodes.length.toString())} stacked ` +
                    `${chalk.magenta(target.name)} PRs`,
            );
        } else {
            await mergePullRequestSquash(githubClient, target.config, target.openPr.number);
            logger.info(`   ${chalk.green('✓')} Squash-merged submodule ${chalk.magenta(target.name)} PR`);
        }
    }

    // === Refresh the main branch so gitlinks point at the merged submodule commits ===
    // The returned SHA is the commit we just pushed; the main PR's checks are gated on it so a
    // stale PR head (pre-push) does not surface the previous commit's failing checks.
    // Named rather than read back from HEAD: the prompt and check polling above can take minutes, and
    // a branch switched in that window must be refused, not refreshed and pushed in place of this one.
    const refreshedMainHeadSha = await refreshMainAfterSubmoduleMerge({
        taskBranch: bottomNode?.head.ref ?? currentBranch,
        refreshedSubmodulePaths: submoduleTargets.map(target => target.path),
        baseBranch: landingTrunk,
        submoduleBase,
        githubClient,
        githubConfig,
        logger,
    });

    // === Restack: nodes above the bottom must carry the refreshed gitlinks ===
    // Only needed when the refresh actually added a commit to the bottom node; cascadeStack
    // skips nodes that already build on their parent's tip, so this is cheap when it did not.
    const expectedHeads = stackNodes
        ? await cascadeStack({ branches: stackNodes.map(node => node.head.ref), logger })
        : new Map<string, string>();

    // === Merge the main PR(s) (re-fetch for fresh draft/SHA state) ===
    logger.info('');

    const nodesToMerge = stackNodes ?? [mainPr];

    // `expectedHeads` now holds every head this run pushed, keyed by branch: the restack's on each
    // node above the bottom, and — added here — the gitlink refresh's on the bottom node itself. Each
    // node's check gate is pinned to its entry, because `pulls.get` lags a push by seconds and keeps
    // reporting the pre-push head — whose green checks are the previous run's results, on a commit
    // that is not the one about to merge. A node the restack had nothing to carry into stays absent:
    // nothing pushed it, so there is no fresh commit to wait for and what GitHub reports is current.
    expectedHeads.set(nodesToMerge[0]!.head.ref, refreshedMainHeadSha);

    for (const node of nodesToMerge) {
        const { data: freshPr } = await githubClient.rest.pulls.get({
            owner: githubConfig.owner,
            repo: githubConfig.repo,
            pull_number: node.number,
        });

        await ensureNotDraft({
            githubClient,
            config: githubConfig,
            prNumber: node.number,
            isDraft: freshPr.draft,
            label: stackNodes ? `Node ${chalk.cyan(node.head.ref)}` : 'Main repository',
            autoYes: true,
            logger,
        });
    }

    // Every node is gated, not just the top: GitHub evaluates `main`'s required checks against each
    // pull request of a stack, and each node lands as its own commit on `main`. The nodes are polled
    // together, so a red node anywhere aborts as soon as GitHub reports it.
    await waitForRequiredChecks({
        client: githubClient,
        config: githubConfig,
        prs: nodesToMerge.map(node => ({
            number: node.number,
            label: stackNodes ? node.head.ref : undefined,
            expectedHeadSha: expectedHeads.get(node.head.ref),
        })),
        logger,
        intervalMs: checkPollIntervalMs,
        timeoutMs: checkPollTimeoutMs,
    });

    if (stackNodes) {
        // Merging the top pull request lands every node below it too, each as its own squash commit
        // and in stack order — one API call for the whole chain, and atomic, so a failure part-way
        // cannot leave the stack half-landed.
        const topNode = stackNodes[stackNodes.length - 1]!;
        logger.info(
            `🔀 Merging stack #${chalk.bold(stack!.number.toString())} via top PR ${chalk.gray(`#${topNode.number}`)}...`,
        );

        const { data: freshTopPr } = await githubClient.rest.pulls.get({
            owner: githubConfig.owner,
            repo: githubConfig.repo,
            pull_number: topNode.number,
        });

        // Merge the head we pushed rather than the one GitHub reports — the gate above already waited
        // for that commit to register, so asking again can only re-introduce the lag. `freshTopPr` is
        // the answer only for a top node this run never pushed, where nothing can be stale.
        const topHeadSha = expectedHeads.get(topNode.head.ref) ?? freshTopPr.head.sha;

        const submitted = await mergeStackAsync(githubClient, githubConfig, topNode.number, topHeadSha);
        await waitForStackMerge({
            githubClient,
            githubConfig,
            prNumber: topNode.number,
            submitted,
            nodeCount: stackNodes.length,
            logger,
            intervalMs: checkPollIntervalMs,
            timeoutMs: checkPollTimeoutMs,
        });
        logger.info(`   ${chalk.green('✓')} Squash-merged ${chalk.bold(stackNodes.length.toString())} stacked PRs`);
    } else {
        logger.info(`🔀 Merging main repository PR ${chalk.gray(`#${mainPr.number}`)}...`);
        await mergePullRequestSquash(githubClient, githubConfig, mainPr.number);
        logger.info(`   ${chalk.green('✓')} Squash-merged main repository PR`);
    }

    // Never switch to the base branch: under git worktrees it is checked out in another one and the
    // checkout would fail. GitHub may have deleted the merged remote branches — that is fine, the
    // local ones survive, which is what lets the caller put the user back where they started.
    logger.info('');
    logger.info(`🎉 Merged task ${chalk.bold(issueId)} (squash), via the GitHub API.`);
}

/**
 * Parameters for {@link assertSubmodulesOnlyInBottomNode}.
 */
interface AssertSubmodulesOnlyInBottomNodeParams {
    branches: string[];
    submodulePaths: string[];
    logger: Logger;
}

/**
 * Refuse to merge when a node above the bottom moves a submodule pointer.
 *
 * Submodule pull requests merge once, before the stack, and the bottom node is then re-pointed at
 * the resulting squash commit. A node higher up that also moves the pointer would be squashed
 * against a base that already has the merged value, so its diff reads as moving the pointer *back* —
 * `main` would end up referencing a commit that no longer exists on the submodule's branch. Keeping
 * submodule work in the bottom node is what makes the whole chain safe, so it is checked rather
 * than documented and hoped for.
 */
async function assertSubmodulesOnlyInBottomNode(params: AssertSubmodulesOnlyInBottomNodeParams): Promise<void> {
    const { branches, submodulePaths, logger } = params;
    const git = simpleGit({ config: ['submodule.recurse=false'] });
    const offenders: string[] = [];

    for (let index = 1; index < branches.length; index++) {
        const parentBranch = branches[index - 1]!;
        const nodeBranch = branches[index]!;

        // This guard runs before anything materialises the upper nodes — only the bottom one has
        // been checked out by now — and a node branch that exists solely on `origin` is the normal
        // state, not an error. Resolving both sides first means the diff describes their real
        // history instead of failing on an absent ref with git's raw "ambiguous argument".
        await ensureLocalBranch(git, parentBranch);
        await ensureLocalBranch(git, nodeBranch);

        const changed = await git.raw([
            'diff',
            '--name-only',
            `${parentBranch}...${nodeBranch}`,
            '--',
            ...submodulePaths,
        ]);

        if (changed.trim()) {
            offenders.push(
                `   ${chalk.cyan(nodeBranch)} moves ${chalk.magenta(changed.trim().split('\n').join(', '))}`,
            );
        }
    }

    if (offenders.length === 0) {
        return;
    }

    logger.error('❌ Cannot merge — submodule changes must live in the bottom node of a stack:');
    for (const offender of offenders) {
        logger.error(offender);
    }

    throw new UsageError(
        'Move the submodule change down to the bottom node (and restack), or split it into its own task.',
    );
}

/**
 * Parameters for {@link waitForStackMerge}.
 */
interface WaitForStackMergeParams {
    githubClient: GithubClient;
    githubConfig: GithubConfig;
    prNumber: number;

    /**
     * What submitting the merge reported — possibly already terminal, in which case nothing is polled.
     */
    submitted: MergeAsyncResult;
    nodeCount: number;
    logger: Logger;

    /**
     * Delay between polls, in milliseconds.
     * @default 5000
     */
    intervalMs?: number;

    /**
     * Maximum time to wait before giving up, in milliseconds.
     * @default 1200000
     */
    timeoutMs?: number;
}

const DEFAULT_STACK_MERGE_INTERVAL_MS = 5_000;
const DEFAULT_STACK_MERGE_TIMEOUT_MS = 1_200_000;

/**
 * Poll an asynchronous stack merge until GitHub reports it landed, was queued, or failed.
 *
 * Bounded by a deadline: `pending` is a legitimate transient state, but it is also what a stack
 * blocked on a review that nobody leaves reports forever. An unattended `task merge --yes` must
 * fail with a diagnosis rather than poll until someone kills it.
 */
async function waitForStackMerge(params: WaitForStackMergeParams): Promise<void> {
    const {
        githubClient,
        githubConfig,
        prNumber,
        submitted,
        nodeCount,
        logger,
        intervalMs = DEFAULT_STACK_MERGE_INTERVAL_MS,
        timeoutMs = DEFAULT_STACK_MERGE_TIMEOUT_MS,
    } = params;

    if (submitted.status !== 'pending') {
        settleStackMerge(submitted, nodeCount, logger);
        return;
    }

    await withTimeout({
        timeoutMs,
        // Bounding the whole loop rather than checking elapsed time between iterations also covers a
        // GitHub request that stalls: an unresponsive API call can no longer hang the wait forever.
        operation: async signal => {
            while (!signal.aborted) {
                const result = await getMergeAsyncStatus(githubClient, githubConfig, prNumber, submitted.uuid);

                if (result.status !== 'pending') {
                    settleStackMerge(result, nodeCount, logger);
                    return;
                }

                logger.info('   Waiting for GitHub to land the stack (pending)...');
                await waitFor(intervalMs);
            }
        },
        onTimeout: () => {
            throw new UsageError(
                `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for GitHub to land the stack of ` +
                    `${nodeCount} PRs via PR #${prNumber} (still pending). It may be ` +
                    'waiting on a required review or a merge queue that has not drained — nothing was merged.',
            );
        },
    });
}

/**
 * What merging a submodule's pinned pull request lands, and the GitHub stack it is kept in, if any.
 */
interface SubmoduleLanding {
    stack: PullRequestStack | null;

    /**
     * Every open pull request merging the pinned one lands, bottom to top — just the pinned one when
     * it is not stacked.
     */
    nodes: SubmoduleLandingNode[];
}

/**
 * A pull request a submodule merge lands.
 */
type SubmoduleLandingNode = Pick<StackPullRequest, 'draft' | 'headRef' | 'number'>;

/**
 * Parameters for {@link resolveSubmoduleLanding}.
 */
interface ResolveSubmoduleLandingParams {
    githubClient: GithubClient;
    config: GithubConfig;

    /**
     * The submodule's pinned pull request.
     */
    openPr: GitHubPR;
}

/**
 * What merging a submodule's pinned pull request lands: the pinned node and, in a stack, every open
 * node below it. Read fresh from GitHub on each call — draft state is what it is now.
 */
async function resolveSubmoduleLanding(params: ResolveSubmoduleLandingParams): Promise<SubmoduleLanding> {
    const { githubClient, config, openPr } = params;
    const stack = await findStackForPr(githubClient, config, openPr.number);
    const nodes = stack
        ? getOpenNodesUpTo(stack, openPr.number)
        : [{ number: openPr.number, headRef: openPr.head.ref, draft: openPr.draft ?? false }];

    return { stack, nodes };
}

/**
 * The still-open nodes of `stack` from its bottom up to and including `prNumber` — what merging that
 * pull request through merge-async lands.
 * @__NO_SIDE_EFFECTS__
 */
function getOpenNodesUpTo(stack: PullRequestStack, prNumber: number): StackPullRequest[] {
    const index = stack.pullRequests.findIndex(node => node.number === prNumber);
    if (index === -1) {
        throw new UsageError(
            `GitHub listed PR #${prNumber} in stack #${stack.number}, but not among its pull requests.`,
        );
    }

    return stack.pullRequests.slice(0, index + 1).filter(node => node.state === 'open');
}

/**
 * Act on a stack merge GitHub reports as finished: `merged` and `enqueued` are success, `failed` and
 * any status this client does not model are an error — never a silent success.
 */
function settleStackMerge(result: MergeAsyncResult, nodeCount: number, logger: Logger): void {
    switch (result.status) {
        case 'merged':
            return;
        case 'enqueued':
            logger.info(`   ${chalk.green('✓')} Stack enqueued in the merge queue — it will land there.`);
            return;
        case 'failed':
            throw new UsageError(
                `GitHub could not merge the stack of ${nodeCount} PRs: ${result.message ?? 'no reason given'}. ` +
                    'Nothing was merged — the stack merge is atomic.',
            );
        default:
            throw new UsageError(
                `GitHub reported an unknown status "${result.status}" for the stack merge of ` +
                    `${nodeCount} PRs. Check the stack on GitHub before re-running.`,
            );
    }
}

/**
 * Discover submodules that participate in the task — those with an open or already-merged PR on
 * the branch they are currently on.
 *
 * Resolved by branch, not by issue ID: a submodule's branch/PR names carry nothing tying them to
 * this task's Linear ID (see `docs/decisions/submodule-branch-resolved-from-gitlink-sha.md`), so
 * the only link left is which branch the submodule's gitlink actually points at right now.
 * {@link resolveSubmoduleCurrentBranch} never skips a detached HEAD — the ordinary state for a
 * gitlink-pinned submodule — which matters here specifically: skipping it would let the main PR
 * merge while that submodule's own PR stays open, exactly the orphaned-gitlink shape this module's
 * header comment warns about.
 */
async function discoverSubmoduleTargets(
    githubClient: GithubClient,
    githubConfig: GithubConfig,
    trunk: string,
    logger: Logger,
): Promise<SubmoduleTarget[]> {
    const submodules = await getSubmoduleInfo();
    const targets: SubmoduleTarget[] = [];

    for (const submodule of submodules) {
        const config = getSubmoduleGithubConfig(submodule.url, githubConfig.token);
        if (!config) {
            logger.warn(`⚠️  Could not parse GitHub URL for submodule ${chalk.magenta(submodule.name)} — skipping`);
            continue;
        }

        const resolved = await resolveSubmoduleCurrentBranch({ submodule, trunk });
        if (resolved.kind === 'base') {
            continue;
        }

        const openPr = await findOpenPrForBranch(githubClient, config, resolved.name);
        const mergedPr = openPr ? null : await findMergedPrForBranch(githubClient, config, resolved.name);

        if (!openPr && !mergedPr) {
            continue;
        }

        targets.push({ name: submodule.name, path: submodule.path, config, openPr });
    }

    return targets;
}

/**
 * Check out a stack's bottom node, so the local half of the merge happens where it belongs.
 *
 * The branch may have no local counterpart at all — `stackTask` creates node branches on the remote,
 * and a worktree only gains one when someone checks that node out — so it is resolved first.
 *
 * A branch checked out in another worktree of the same clone cannot be checked out here. Git says so
 * and says nothing about what to do, which is the difference between an error and an answer.
 */
async function checkoutBottomNode(branch: string, baseBranch: string, logger: Logger): Promise<void> {
    const git = simpleGit({ config: ['submodule.recurse=false'] });

    logger.info('');
    logger.info(`🔽 Moving to the stack's bottom node ${chalk.cyan(branch)}...`);

    await ensureLocalBranch(git, branch);

    try {
        await git.checkout(branch);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('already checked out')) {
            throw error;
        }

        throw new UsageError(
            `The stack's bottom node ${chalk.cyan(branch)} is checked out in another worktree, and the merge ` +
                `has to run there — it merges ${chalk.cyan(baseBranch)} into that branch locally before any PR ` +
                `is touched. Run the merge from that worktree, or switch it to another branch first.`,
        );
    }
}

/**
 * Abort the merge if a stack node's title carries no node title.
 *
 * Every node's commit title is rebuilt from the node title its pull request title ends with, and
 * nothing else records it. Checked as soon as the stack is known, before anything is checked out or
 * changed, so a refusal leaves the working tree as it was.
 */
function assertStackNodesNamed(nodes: readonly GitHubPR[]): void {
    const unnamed = nodes.filter(node => readNodeTitle(node.title) === undefined);
    if (unnamed.length === 0) {
        return;
    }

    const list = unnamed.map(node => `  #${node.number} ${node.title}`).join('\n');
    throw new UsageError(
        `Every stack node's title ends with its node title, after " — ", and these do not:\n${list}\n` +
            'Add " — <node title>" to each title on GitHub and run the merge again.',
    );
}

/**
 * Abort the merge if the main repository has uncommitted changes.
 *
 * The mirror of {@link assertSubmodulesReady}, for the repository the merge actually commits in.
 */
async function assertMainRepoClean(logger: Logger): Promise<void> {
    const git = simpleGit({ config: ['submodule.recurse=false'] });
    const status = await git.status();

    if (status.files.length === 0) {
        return;
    }

    logger.error('❌ Cannot merge — the main repository has uncommitted changes:');
    for (const file of status.files.slice(0, 10)) {
        logger.error(`   ${chalk.cyan(file.path)}`);
    }
    if (status.files.length > 10) {
        logger.error(`   ${chalk.gray(`…and ${status.files.length - 10} more`)}`);
    }

    throw new UsageError(
        'Commit, push or discard the changes and try again — the merge refreshes and restacks branches ' +
            'locally, and will not commit on your behalf.',
    );
}

/**
 * Parameters for {@link assertSubmodulesReady}.
 */
export interface AssertSubmodulesReadyParams {
    /**
     * GitHub client.
     */
    githubClient: GithubClient;

    /**
     * GitHub configuration for the main repository; each submodule's own is derived from it.
     */
    githubConfig: GithubConfig;

    /**
     * The trunk the submodules follow — see `MergeTaskPrsParams.baseBranch`.
     */
    trunk: string;

    /**
     * Logger instance.
     */
    logger: Logger;
}

/**
 * Abort the merge if any submodule is not safe to proceed with, per `assertSubmoduleReady`: dirty,
 * with unpushed commits, on a non-base branch with no open pull request, or a detached HEAD
 * resolving to no remote branch at all. The merge is performed via the GitHub API against
 * already-pushed commits, so uncommitted or unpushed submodule work would be silently left out of
 * the merged result; a submodule stuck on a non-base branch with no PR would let the main PR merge
 * while that submodule's own pull request stays open — the orphaned-gitlink shape this module's
 * header comment warns about.
 *
 * Every submodule is judged, not only ones this task happens to touch: a broken submodule anywhere
 * in the working tree is exactly what `verify-submodule-refs.ts`'s STRICT_MODE would later catch on
 * `main`, so refusing here is strictly earlier and more actionable.
 *
 * `assertSubmoduleReady` performs no mutation of its own — no checkout, no commit, no push — which
 * is what makes it safe to call from this guard slot, immediately after `assertMainRepoClean` and
 * before `checkoutBottomNode` moves the working tree. A submodule whose pull request already merged
 * reports `park-on-base` rather than being acted on immediately: resetting it is a working-tree
 * mutation, and this guard must stay free of those, so the caller performs it later, once the
 * bottom-node checkout gives the resulting gitlink change somewhere to land.
 *
 * Exported (its only production caller stays {@link mergeTaskPrs}) so its placement — free of any
 * working-tree mutation — can be tested directly, against real temp repos, without driving the rest
 * of a merge.
 * @returns The submodules that should be parked on base, in discovery order.
 */
export async function assertSubmodulesReady(params: AssertSubmodulesReadyParams): Promise<SubmoduleInfo[]> {
    const { githubClient, githubConfig, trunk, logger } = params;
    const submodules = await getSubmoduleInfo();
    const toPark: SubmoduleInfo[] = [];

    for (const submodule of submodules) {
        const submoduleConfig = getSubmoduleGithubConfig(submodule.url, githubConfig.token);
        if (!submoduleConfig) {
            logger.warn(
                `⚠️  Could not parse GitHub URL for submodule ${chalk.magenta(submodule.name)} — skipping its readiness check`,
            );
            continue;
        }

        // `assertSubmoduleReady`'s detached-HEAD resolution reads remote-tracking refs directly and
        // runs no fetch of its own (see its doc) — the submodule's gitlink commit may sit on a
        // branch this checkout has never fetched before (mirrors `checkoutSubmodules.ts`'
        // `checkoutSubmoduleBranch`, which fetches for the same reason).
        if (submodule.detached) {
            await simpleGit({ baseDir: submodule.path }).fetch('origin');
        }

        const readiness = await assertSubmoduleReady({
            submodule,
            trunk,
            githubClient,
            githubConfig: submoduleConfig,
        });

        if (readiness.kind === 'park-on-base') {
            toPark.push(submodule);
        }
    }

    return toPark;
}

/**
 * Parameters for {@link confirmMerge}.
 */
interface ConfirmMergeParams {
    githubClient: GithubClient;
    mainConfig: GithubConfig;
    /**
     * Main-repository PRs to merge, bottom to top — one entry unless the task is a stack.
     */
    mainPrs: GitHubPR[];
    submoduleTargets: SubmoduleTarget[];
    autoYes: boolean;
    logger: Logger;
}

/**
 * Log the merge plan — every PR with its state, clickable URL and unresolved-review-comment count —
 * and ask before landing any of it. Throws {@link UsageError} if the user declines.
 *
 * **It asks every time**, unless `autoYes`. An earlier version prompted only when some PR had
 * unresolved threads, which meant the ordinary case — a clean stack — merged several pull requests
 * into `main` with nobody asked. Merging is irreversible and outward-facing, and "nothing to inspect"
 * is not the same as "go ahead". `--yes` is how a caller says it has already decided.
 *
 * Answering yes also covers taking any draft out of draft, which is why nothing prompts per node
 * afterwards: the plan below names which PRs are drafts, so one answer is an informed one.
 */
async function confirmMerge(params: ConfirmMergeParams): Promise<void> {
    const { githubClient, mainConfig, mainPrs, submoduleTargets, autoYes, logger } = params;

    logger.info('');
    logger.info(chalk.bold('📋 The following PRs will be squash-merged (submodules first):'));

    let totalUnresolved = 0;
    let drafts = 0;
    let submodulePrCount = 0;

    for (const target of submoduleTargets) {
        if (target.openPr) {
            const { nodes } = await resolveSubmoduleLanding({
                githubClient,
                config: target.config,
                openPr: target.openPr,
            });
            submodulePrCount += nodes.length;

            const unresolved = await countUnresolvedReviewThreads(githubClient, target.config, target.openPr.number);
            totalUnresolved += unresolved;
            logger.info(
                `   ${chalk.magenta(target.name)} ${chalk.gray(`#${target.openPr.number}`)} ${target.openPr.title} ` +
                    formatState(target.openPr.draft) +
                    formatUnresolved(unresolved),
            );
            logger.info(`      ${chalk.blueBright(chalk.underline(target.openPr.html_url))}`);

            // A stacked submodule PR lands every open node below it too, each made ready first —
            // so the plan names them, drafts marked, for one answer to cover all of them.
            for (const node of nodes) {
                drafts += node.draft ? 1 : 0;
                if (node.number !== target.openPr.number) {
                    logger.info(
                        `      ↳ lands with ${chalk.cyan(node.headRef)} ${chalk.gray(`#${node.number}`)} ` +
                            formatState(node.draft),
                    );
                }
            }
        } else {
            logger.info(
                `   ${chalk.magenta(target.name)} ${chalk.gray('(PR already merged — will refresh reference)')}`,
            );
        }
    }

    for (const pr of mainPrs) {
        const unresolved = await countUnresolvedReviewThreads(githubClient, mainConfig, pr.number);
        totalUnresolved += unresolved;
        drafts += pr.draft ? 1 : 0;
        logger.info(
            `   ${chalk.cyan(mainConfig.repo)} ${chalk.gray(`#${pr.number}`)} ${pr.title} ` +
                formatState(pr.draft) +
                formatUnresolved(unresolved),
        );
        logger.info(`      ${chalk.blueBright(chalk.underline(pr.html_url))}`);
    }

    if (autoYes) {
        return;
    }

    const prCount = mainPrs.length + submodulePrCount;
    const notes: string[] = [];
    if (totalUnresolved > 0) {
        notes.push(`${totalUnresolved} unresolved comment${totalUnresolved === 1 ? '' : 's'}`);
    }
    if (drafts > 0) {
        notes.push(`${drafts} draft${drafts === 1 ? '' : 's'} to convert`);
    }

    // A prompt is a gate only where someone can answer it. Driven by an agent there is no terminal,
    // and enquirer waits forever rather than taking the default — so this says so instead of hanging.
    // `--yes` is how the human's answer travels into an unattended run; it is not a way for a caller
    // to decide on their behalf that nothing needed looking at.
    if (!process.stdin.isTTY) {
        throw new UsageError(
            `Merging ${prCount === 1 ? 'this pull request' : `these ${prCount} pull requests`} needs a yes, and ` +
                `there is no terminal to ask in. Re-run it yourself, or pass ${chalk.cyan('--yes')} — which means ` +
                `the human already agreed to this merge, not that nothing looked worth checking.`,
        );
    }

    logger.info('');
    const { proceed } = await enquirer.prompt<{ proceed: boolean }>({
        type: 'confirm',
        name: 'proceed',
        message:
            `Squash-merge ${prCount === 1 ? 'this pull request' : `all ${prCount} pull requests`}` +
            `${notes.length > 0 ? ` (${notes.join(', ')})` : ''}?`,
    });

    if (!proceed) {
        logger.info('Aborted — no PRs were merged.');
        throw new UsageError('Merge cancelled by user.');
    }
}

/**
 * Format a pull request's draft state for the confirmation summary. Only drafts are called out —
 * "ready" is the expected state and saying so on every line buys nothing.
 * @__NO_SIDE_EFFECTS__
 */
function formatState(isDraft: boolean | null | undefined): string {
    return isDraft ? chalk.yellow('(draft) ') : '';
}

/**
 * Format an unresolved-review-comment count for the confirmation summary.
 * @__NO_SIDE_EFFECTS__
 */
function formatUnresolved(count: number): string {
    if (count === 0) {
        return chalk.gray('(no unresolved comments)');
    }
    return chalk.yellow(`(${count} unresolved comment${count === 1 ? '' : 's'})`);
}

/**
 * Parameters for {@link ensureNotDraft}.
 */
interface EnsureNotDraftParams {
    githubClient: GithubClient;
    config: GithubConfig;
    prNumber: number;
    isDraft: boolean | null | undefined;
    label: string;
    autoYes: boolean;
    logger: Logger;
}

/**
 * Ensure a PR is ready for review. If it is a draft, prompt (or auto-convert when `autoYes`) to
 * convert it; declining aborts the merge with an actionable error.
 */
async function ensureNotDraft(params: EnsureNotDraftParams): Promise<void> {
    const { githubClient, config, prNumber, isDraft, label, autoYes, logger } = params;

    if (!isDraft) {
        return;
    }

    let convert = autoYes;
    if (!autoYes) {
        const { confirmed } = await enquirer.prompt<{ confirmed: boolean }>({
            type: 'confirm',
            name: 'confirmed',
            message: `${label} PR #${prNumber} is a draft. Convert it to ready for review and merge?`,
        });
        convert = confirmed;
    }

    if (!convert) {
        throw new UsageError(
            `${label} PR #${prNumber} is a draft — aborting. Convert it to ready (e.g. \`task ready\`) and try again.`,
        );
    }

    logger.info(`🚀 Converting ${label} PR ${chalk.gray(`#${prNumber}`)} from draft to ready...`);
    await convertPrToReady(githubClient, config, prNumber);
}
