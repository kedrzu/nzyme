import { extractBranchVersion } from './branchVersionHelpers.js';

/**
 * Parameters for building a task pull request title.
 */
export interface BuildTaskPrTitleParams {
    issueId: string;
    issueTitle: string;
    projectName?: string;

    /**
     * The logical name of a stacked PR node, shown after the task title.
     */
    nodeTitle?: string;

    /**
     * The branch the PR is opened from; a `--vN` version above 1 becomes a ` (vN)` suffix, also on
     * a stack-node branch. Omit it for a branch that does not follow the task branch naming.
     */
    branchName?: string;
}

/**
 * Build the title of a task's pull request, task first and project last:
 * `[ID] Title (vN) — Node title [Project]`.
 *
 * ` (vN)` marks a re-opened task's later versions so the attempts can be told apart, ` — Node title`
 * names a stacked PR node, and ` [Project]` is left out when there is no project.
 * @__NO_SIDE_EFFECTS__
 */
export function buildTaskPrTitle(params: BuildTaskPrTitleParams): string {
    const { issueId, issueTitle, projectName, nodeTitle, branchName } = params;
    const version = branchName ? extractBranchVersion(branchName) : 1;
    const versionSuffix = version > 1 ? ` (v${version})` : '';
    const nodeSuffix = nodeTitle ? ` — ${nodeTitle}` : '';
    const projectSuffix = projectName ? ` [${projectName}]` : '';
    return `[${issueId}] ${issueTitle}${versionSuffix}${nodeSuffix}${projectSuffix}`;
}
