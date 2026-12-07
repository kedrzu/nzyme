import type { LinearClient } from '@linear/sdk';
import { InvalidInputLinearError } from '@linear/sdk';

import type { TaskTitleSource } from '@nzyme/github-cli/utils/TaskTitleSource.js';

/**
 * Load the title and project a task's pull request titles are built from.
 *
 * @returns `undefined` when Linear does not know the ID — a branch named after a Sentry short ID, say.
 * Linear answers an unknown issue ID with an `InvalidInput` error ("Entity not found: Issue"); every
 * other failure (network, authentication) is rethrown, so it is never mistaken for an unknown task.
 */
export async function loadTaskTitleSource(
    linearClient: LinearClient,
    issueId: string,
): Promise<TaskTitleSource | undefined> {
    try {
        const issue = await linearClient.issue(issueId);
        const project = await issue.project;
        return { identifier: issue.identifier, title: issue.title, projectName: project?.name };
    } catch (error) {
        if (error instanceof InvalidInputLinearError) {
            return undefined;
        }

        throw error;
    }
}
