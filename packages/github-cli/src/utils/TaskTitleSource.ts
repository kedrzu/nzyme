/**
 * The part of a task its pull request titles are built from, as the tracker records it.
 */
export interface TaskTitleSource {
    title: string;
    projectName?: string;
}
