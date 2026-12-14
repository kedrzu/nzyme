import { UsageError } from '@nzyme/cli-core';

import type {
    LinearCreatedEntry,
    LinearDocsBackend,
    LinearProject,
    LinearProjectHealth,
    LinearProjectStatus,
    LinearProjectStatusType,
} from '../backend/LinearDocsBackend.js';
import type { SyncState } from '../state/StateStore.js';
import { requireText } from './requireText.js';
import { resolveProject } from './resolveProject.js';

/** The label of a project that never ends: it gets no updates, health or status from an agent. */
export const PERPETUAL_LABEL = 'Perpetual';

/** The healths an update sets. */
export const PROJECT_HEALTHS = ['onTrack', 'atRisk', 'offTrack'] as const satisfies readonly LinearProjectHealth[];

/** The statuses an update may move a project to. */
export const PROJECT_UPDATE_STATUSES = [
    'started',
    'paused',
    'completed',
    'canceled',
] as const satisfies readonly LinearProjectStatusType[];

export type ProjectUpdateStatus = (typeof PROJECT_UPDATE_STATUSES)[number];

export interface PostProjectUpdateParams {
    backend: LinearDocsBackend;
    /** The sync's state: the projects the last pull listed. */
    state: SyncState;
    /** The project's folder, id or URL. */
    project: string;
    /** Markdown. */
    text: string;
    health: LinearProjectHealth;
    status?: ProjectUpdateStatus;
}

export interface PostProjectUpdateResult {
    project: LinearProject;
    update: LinearCreatedEntry;
    /** Set when the project's status was changed. */
    status?: LinearProjectStatus;
}

/**
 * Posts a project update with its health and, when given, moves the project to a status. Only the project's lead may,
 * and never on a `Perpetual` project: everything is checked before anything is written.
 */
export async function postProjectUpdate(params: PostProjectUpdateParams): Promise<PostProjectUpdateResult> {
    const { backend } = params;
    const reference = resolveProject(params.state, params.project);
    const body = requireText(params.text);
    const viewer = await backend.viewer();
    const [project] = await backend.getProjects([reference.id]);
    if (project == null) {
        throw new UsageError(`The project ${reference.name} is archived in Linear or no longer visible to the user.`);
    }

    const refusals: string[] = [];
    if (project.labels.includes(PERPETUAL_LABEL)) {
        refusals.push(`it carries the \`${PERPETUAL_LABEL}\` label: a project that never ends gets no updates`);
    }
    if (project.leadId !== viewer.id) {
        refusals.push(
            project.leadId == null
                ? 'it has no lead, and only the lead posts updates'
                : 'the user is not its lead, and only the lead posts updates; add what you learned with `docs comment`',
        );
    }
    if (refusals.length > 0) {
        throw new UsageError(`No update posted on ${project.name}: ${refusals.join('; ')}.`);
    }

    const status = params.status == null ? undefined : await findStatus(backend, params.status);
    // The status first: setting it again on a retry changes nothing, while posting the update twice notifies twice.
    if (status != null) {
        await backend.setProjectStatus({ projectId: project.id, statusId: status.id });
    }
    const update = await backend.createProjectUpdate({ projectId: project.id, body, health: params.health });
    return { project, update, status };
}

async function findStatus(backend: LinearDocsBackend, type: ProjectUpdateStatus): Promise<LinearProjectStatus> {
    const statuses = await backend.listProjectStatuses();
    const status = statuses.find(candidate => candidate.type === type);
    if (status == null) {
        const known = [...new Set(statuses.map(candidate => candidate.type))].join(', ');
        throw new UsageError(`The workspace has no project status of the kind \`${type}\`; it has ${known}.`);
    }
    return status;
}
