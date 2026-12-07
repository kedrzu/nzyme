/**
 * The part of a task its pull request titles are built from, as the tracker records it.
 */
export interface TaskTitleSource {
    /**
     * The task's ID as the tracker has it now, which every title leads with. The ID a branch was named
     * after may be an older one the tracker still resolves — a task moved to another team keeps
     * answering to its old ID — so a title never takes the ID from the branch.
     */
    identifier: string;
    title: string;
    projectName?: string;
}
