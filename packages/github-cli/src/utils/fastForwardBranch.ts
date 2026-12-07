import chalk from 'chalk';
import type { SimpleGit } from 'simple-git';
import { simpleGit } from 'simple-git';

import type { Logger } from '@nzyme/logging/Logger.js';

/**
 * Fast-forward a local branch to match origin/<branch>.
 *
 * Worktrees of one clone share refs, so moving the ref of a branch that another worktree has checked
 * out moves that worktree's HEAD without touching its index or files — its status then shows the
 * incoming commits as a staged revert. A branch held by a worktree is therefore fast-forwarded by a
 * merge inside that worktree, and only when it is clean; uncommitted work there is its owner's to
 * resolve, so the branch is left alone with a warning. The merge moves submodule gitlinks without
 * moving the submodules' checkouts, so they are updated after it; that update may have to fetch, and
 * its failure is reported on its own, since the branch has already moved. A branch checked out nowhere has
 * only its ref moved, and only when that is a fast-forward; git refuses the move when a worktree is in
 * the middle of rebasing or bisecting the branch, which leaves it alone with a warning.
 */
export async function fastForwardBranch(
    git: SimpleGit,
    branch: string,
    logger: Logger,
    repoDisplayName: string,
): Promise<void> {
    const localRef = `refs/heads/${branch}`;
    const remoteRef = `refs/remotes/origin/${branch}`;

    try {
        const holder = await findWorktreeHolding(git, localRef);

        if (holder) {
            if ((await holder.git.raw(['status', '--porcelain'])).trim() !== '') {
                logger.warn(
                    `   ⚠️  Left ${chalk.cyan(branch)} in ${repoDisplayName} as it is — ${holder.path} has it checked out with uncommitted changes`,
                );
                return;
            }

            await holder.git.raw(['merge', '--ff-only', remoteRef]);

            try {
                await holder.git.raw(['submodule', 'update', '--init', '--recursive']);
            } catch {
                logger.warn(
                    `   ⚠️  Fast-forwarded ${chalk.cyan(branch)} in ${repoDisplayName}, but could not update the submodules in ${holder.path} — run ${chalk.cyan('git submodule update --init --recursive')} there`,
                );
                return;
            }
        } else {
            const localHead = (await git.raw(['rev-parse', '--verify', '--quiet', localRef])).trim();
            if (localHead !== '' && (await git.raw(['merge-base', localHead, remoteRef])).trim() !== localHead) {
                logger.warn(
                    `   ⚠️  Left ${chalk.cyan(branch)} in ${repoDisplayName} as it is — it has commits ${chalk.cyan(`origin/${branch}`)} does not`,
                );
                return;
            }

            // Not `update-ref`: `branch -f` refuses a branch in use by any worktree, including one
            // paused mid-rebase or mid-bisect, which `worktree list` shows as detached.
            await git.raw(['branch', '-f', branch, remoteRef]);
        }

        logger.info(`   ${chalk.green('✓')} Fast-forwarded ${chalk.cyan(branch)} in ${repoDisplayName}`);
    } catch {
        logger.warn(`   ⚠️  Could not fast-forward ${chalk.cyan(branch)} in ${repoDisplayName}`);
    }
}

/**
 * A worktree that has a branch checked out, and a git instance working inside it.
 */
interface BranchHolder {
    path: string;
    git: SimpleGit;
}

/**
 * Find the worktree of this clone that has `localRef` checked out, or `null` when none does.
 *
 * The current worktree is matched by its own HEAD rather than through `worktree list`, which names a
 * submodule's worktree by its git directory instead of its working tree.
 */
async function findWorktreeHolding(git: SimpleGit, localRef: string): Promise<BranchHolder | null> {
    const currentRef = (await git.raw(['symbolic-ref', '--quiet', 'HEAD']).catch(() => '')).trim();
    if (currentRef === localRef) {
        const path = (await git.revparse(['--show-toplevel'])).trim();
        return { path, git };
    }

    let worktree: string | null = null;
    for (const line of (await git.raw(['worktree', 'list', '--porcelain'])).split('\n')) {
        if (line.startsWith('worktree ')) {
            worktree = line.slice('worktree '.length);
        } else if (line === `branch ${localRef}` && worktree != null) {
            return { path: worktree, git: simpleGit(worktree) };
        }
    }

    return null;
}
