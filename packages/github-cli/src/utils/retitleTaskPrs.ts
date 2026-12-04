import chalk from 'chalk';

import type { Logger } from '@nzyme/logging/Logger.js';

import type { GithubConfig } from '../GithubConfig.js';
import type { TaskTitleSource } from './buildTaskPrTitle.js';
import { buildTaskPrTitle } from './buildTaskPrTitle.js';
import type { GithubClient } from './createGithubClient.js';
import { readNodeTitle } from './stackNodeTitle.js';

/**
 * Parameters for {@link retitleTaskPrs}.
 */
export interface RetitleTaskPrsParams {
    githubClient: GithubClient;
    githubConfig: GithubConfig;
    issueId: string;

    /**
     * The task as the tracker records it now — its title and project make up every pull request's title.
     */
    task: TaskTitleSource;

    /**
     * The task's open pull requests: the nodes of its stack, or its one pull request.
     */
    prs: RetitleTaskPr[];

    /**
     * Whether `prs` are the nodes of a stack, each titled with its own node title last.
     */
    stacked: boolean;

    logger: Logger;
}

/**
 * The part of a task's pull request its title is rebuilt from.
 */
export interface RetitleTaskPr {
    number: number;
    title: string;
    head: { ref: string };
}

/**
 * Bring every pull request of a task to the title the task has now,
 * `[ID] Task title (vN) [Project] — Node title`, right before it merges.
 *
 * GitHub titles each squash commit from its pull request's title, and a stack takes no per-node commit
 * title, so the title on GitHub is what reaches the history. Rebuilding it here picks up a task or
 * project renamed in the tracker since the pull request was opened. A stack node's own title is read
 * back from its current title; a pull request already carrying its target title is not updated.
 *
 * @throws when a stack node's title carries no node title — the caller checks this before anything
 * moves, so reaching it means the title changed in between.
 */
export async function retitleTaskPrs(params: RetitleTaskPrsParams): Promise<void> {
    const { githubClient, githubConfig, issueId, task, prs, stacked, logger } = params;

    for (const pr of prs) {
        const target = buildTaskPrTitle({
            issueId,
            issueTitle: task.title,
            projectName: task.projectName,
            branchName: pr.head.ref,
            nodeTitle: stacked ? requireNodeTitle(pr) : undefined,
        });

        if (target === pr.title) {
            continue;
        }

        await githubClient.rest.pulls.update({
            owner: githubConfig.owner,
            repo: githubConfig.repo,
            pull_number: pr.number,
            title: target,
        });
        logger.info(`   ✏️  ${chalk.gray(`#${pr.number}`)} retitled ${chalk.bold(target)}`);
    }
}

function requireNodeTitle(pr: RetitleTaskPr): string {
    const nodeTitle = readNodeTitle(pr.title);
    if (nodeTitle === undefined) {
        throw new Error(`Stack node #${pr.number} has no node title in "${pr.title}"`);
    }

    return nodeTitle;
}
