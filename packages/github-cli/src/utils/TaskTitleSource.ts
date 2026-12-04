/**
 * The part of a task its pull request titles are built from, as the tracker records it.
 */
export interface TaskTitleSource {
    /**
     * The ID the tracker gives the task now: a branch cut before the task moved team still carries its
     * old ID, and the title has to name the team the task is in now.
     */
    identifier: string;
    title: string;
    projectName?: string;
}
