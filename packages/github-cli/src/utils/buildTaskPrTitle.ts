import { extractBranchVersion } from './branchVersionHelpers.js';

/**
 * The part of a task its pull request titles are built from, as the tracker records it.
 */
export interface TaskTitleSource {
    title: string;
    projectName?: string;
}

/**
 * Parameters for building a task pull request title.
 */
export interface BuildTaskPrTitleParams {
    issueId: string;
    issueTitle: string;
    projectName?: string;

    /**
     * The logical name of a stacked PR node, the title's last part.
     */
    nodeTitle?: string;

    /**
     * The branch the PR is opened from; a `--vN` version above 1 becomes a ` (vN)` suffix, also on
     * a stack-node branch. Omit it for a branch that does not follow the task branch naming.
     */
    branchName?: string;
}

/**
 * Build the title of a task's pull request: `[ID] Title (vN) [Project] — Node title`.
 * @util
 *
 * ` (vN)` marks a re-opened task's later versions so the attempts can be told apart, ` [Project]` is
 * left out when there is no project, and ` — Node title` names a stacked PR node. The node title comes
 * last so it can always be read back from the title — see `readNodeTitle`.
 * @__NO_SIDE_EFFECTS__
 */
export function buildTaskPrTitle(params: BuildTaskPrTitleParams): string {
    const { issueId, issueTitle, projectName, nodeTitle, branchName } = params;
    const version = branchName ? extractBranchVersion(branchName) : 1;
    const versionSuffix = version > 1 ? ` (v${version})` : '';
    const projectSuffix = projectName ? ` [${projectName}]` : '';
    const nodeSuffix = nodeTitle ? `${NODE_TITLE_SEPARATOR}${nodeTitle}` : '';
    return `[${issueId}] ${issueTitle}${versionSuffix}${projectSuffix}${nodeSuffix}`;
}

/**
 * What separates a stacked PR node's logical name from the rest of its title.
 */
export const NODE_TITLE_SEPARATOR = ' — ';
