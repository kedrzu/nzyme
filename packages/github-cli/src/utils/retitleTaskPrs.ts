import chalk from 'chalk';

import type { Logger } from '@nzyme/logging/Logger.js';
import { assert } from '@nzyme/utils/assert.js';

import type { GithubConfig } from '../GithubConfig.js';
import type { TaskTitleSource } from './TaskTitleSource.js';
import { buildTaskPrTitle } from './buildTaskPrTitle.js';
import type { GithubClient } from './createGithubClient.js';
import { readNodeTitle } from './stackNodeTitle.js';

/**
 * Parameters for {@link retitleTaskPrs}.
 */
export interface RetitleTaskPrsParams {
    githubClient: GithubClient;
    githubConfig: GithubConfig;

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
 * project renamed in the tracker since the pull request was opened, and the task's current ID — never
 * the older one its branch may be named after. A stack node's own title is read
 * back from its current title; a pull request already carrying its target title is not updated.
 *
 * Every stack node's title must already carry its node title: the caller checks that before anything
 * moves.
 */
export async function retitleTaskPrs(params: RetitleTaskPrsParams): Promise<void> {
    const { githubClient, githubConfig, task, prs, stacked, logger } = params;

    for (const pr of prs) {
        const nodeTitle = stacked ? readNodeTitle(pr.title) : undefined;
        if (stacked) {
            assert(nodeTitle, `Stack node #${pr.number} has no node title in "${pr.title}"`);
        }

        const target = buildTaskPrTitle({
            issueId: task.identifier,
            issueTitle: task.title,
            projectName: task.projectName,
            branchName: pr.head.ref,
            nodeTitle,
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
