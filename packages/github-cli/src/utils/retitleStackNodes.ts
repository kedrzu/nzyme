import chalk from 'chalk';

import type { Logger } from '@nzyme/logging/Logger.js';

import type { GithubConfig } from '../GithubConfig.js';
import { buildTaskPrTitle } from './buildTaskPrTitle.js';
import type { GithubClient } from './createGithubClient.js';
import { readStackNodeTitle } from './stackNodeTitle.js';

/**
 * Parameters for {@link retitleStackNodes}.
 */
export interface RetitleStackNodesParams {
    githubClient: GithubClient;
    githubConfig: GithubConfig;
    issueId: string;

    /**
     * The task the stack belongs to — its title and project make up every node's full title.
     */
    task: RetitleStackNodesTask;

    /**
     * The stack's pull requests, bottom to top.
     */
    nodes: RetitleStackNode[];

    logger: Logger;
}

/**
 * The task whose title every node of its stack carries.
 */
export interface RetitleStackNodesTask {
    title: string;
    projectName?: string;
}

/**
 * The part of a stack node's pull request its full title is built from.
 */
export interface RetitleStackNode {
    number: number;
    title: string;

    /**
     * The description; only the bottom node's is read, for the logical title kept in its managed block.
     */
    body: string | null;
    head: { ref: string };
}

/**
 * Give every node of a stack its full task title, `[ID] Task title (vN) — Node title [Project]`,
 * right before the stack merges.
 *
 * GitHub squash-merges each node as its own commit titled from that pull request's title, and takes no
 * per-node commit title, so the title on GitHub is the only way the full convention reaches the
 * history. While the stack is open the nodes keep shorter titles: the bottom one the task title (its
 * own logical title lives in its description, see `readStackNodeTitle`), the rest their logical name.
 *
 * Idempotent: a node above the bottom whose title already starts with `[ID] ` is taken as retitled by
 * an earlier, interrupted run, and a node already carrying its target title is not updated.
 */
export async function retitleStackNodes(params: RetitleStackNodesParams): Promise<void> {
    const { githubClient, githubConfig, issueId, task, nodes, logger } = params;

    for (const [index, node] of nodes.entries()) {
        const target = resolveTargetTitle(node, index === 0);
        if (target === node.title) {
            continue;
        }

        await githubClient.rest.pulls.update({
            owner: githubConfig.owner,
            repo: githubConfig.repo,
            pull_number: node.number,
            title: target,
        });
        logger.info(`   ✏️  ${chalk.gray(`#${node.number}`)} retitled ${chalk.bold(target)}`);
    }

    function resolveTargetTitle(stackNode: RetitleStackNode, isBottom: boolean): string {
        if (!isBottom && stackNode.title.startsWith(`[${issueId}] `)) {
            return stackNode.title;
        }

        return buildTaskPrTitle({
            issueId,
            issueTitle: task.title,
            projectName: task.projectName,
            branchName: stackNode.head.ref,
            nodeTitle: isBottom ? readStackNodeTitle(stackNode.body) : stackNode.title,
        });
    }
}
