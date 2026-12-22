import type { GithubConfig } from '../GithubConfig.js';
import type { GithubClient } from './createGithubClient.js';

type PullsListParams = NonNullable<Parameters<GithubClient['rest']['pulls']['list']>[0]>;

type PullsListPr = Awaited<ReturnType<GithubClient['rest']['pulls']['list']>>['data'][0];

/**
 * The part of a pull request {@link isSameRepositoryPr} reads.
 */
export interface PrHeadRepository {
    head: { repo?: { full_name: string } | null };
}

/**
 * Whether a pull request's head branch lives in the configured repository itself.
 *
 * A pull request whose head is in another repository can carry any branch name and any title, so
 * matching it by name would pick a pull request this repository's own branches never produced. A
 * pull request whose head repository no longer exists (`head.repo` is `null`) is not from this
 * repository either. GitHub treats owner and repository names case-insensitively, and so does this.
 * @util
 */
export function isSameRepositoryPr(pr: PrHeadRepository, config: Pick<GithubConfig, 'owner' | 'repo'>): boolean {
    const fullName = pr.head.repo?.full_name;
    if (!fullName) {
        return false;
    }

    return fullName.toLowerCase() === `${config.owner}/${config.repo}`.toLowerCase();
}

/**
 * List the configured repository's pull requests whose head branch lives in that same repository.
 *
 * Every lookup that picks a pull request to act on by its branch name or title lists through this,
 * so none of them can match a pull request opened from another repository.
 */
export async function listRepositoryPrs(
    client: GithubClient,
    config: GithubConfig,
    params: Omit<PullsListParams, 'owner' | 'repo'>,
): Promise<PullsListPr[]> {
    const { data } = await client.rest.pulls.list({ ...params, owner: config.owner, repo: config.repo });

    return data.filter(pr => isSameRepositoryPr(pr, config));
}
