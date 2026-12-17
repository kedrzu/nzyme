import type { LinearCreatedEntry, LinearDocsBackend, LinearProjectMeta } from '../backend/LinearDocsBackend.js';
import type { SyncState } from '../state/StateStore.js';
import { requireText } from './requireText.js';
import { resolveProject } from './resolveProject.js';

export interface PostProjectCommentParams {
    backend: LinearDocsBackend;
    /** The sync's state: the projects the last pull listed. */
    state: SyncState;
    /** The project's folder, id or URL. */
    project: string;
    /** Markdown. */
    text: string;
}

export interface PostProjectCommentResult {
    project: LinearProjectMeta;
    comment: LinearCreatedEntry;
}

/** Adds a comment on a project itself, an entry of its log; the next pull shows it in the project's `comments.md`. */
export async function postProjectComment(params: PostProjectCommentParams): Promise<PostProjectCommentResult> {
    const project = resolveProject(params.state, params.project);
    const body = requireText(params.text);
    const comment = await params.backend.createProjectComment({ projectId: project.id, body });
    return { project, comment };
}
