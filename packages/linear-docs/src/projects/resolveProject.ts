import { basename, dirname } from 'node:path';

import { UsageError } from '@nzyme/cli-core';

import type { LinearProjectMeta } from '../backend/LinearDocsBackend.js';
import type { SyncState } from '../state/StateStore.js';

/**
 * The project a command names, as the last pull listed it: by its folder in the documents folder (`website`,
 * `projects/website`, `documents/projects/website/`), its id or its Linear URL. Throws a `UsageError` for a project
 * the mirror does not know.
 * @__NO_SIDE_EFFECTS__
 */
export function resolveProject(state: SyncState, reference: string): LinearProjectMeta {
    const projects = Object.values(state.projects);
    const wanted = reference.trim();
    const slugId = projectSlugId(wanted);
    const folder = wanted.replace(/\/+$/, '').replace(/^(?:\.\/)?(?:documents\/)?(?:projects\/)?/, '');
    const found =
        state.projects[wanted] ??
        (slugId == null ? undefined : projects.find(project => projectSlugId(project.url) === slugId)) ??
        projects.find(project => projectFolder(state, project.id) === folder);
    if (found == null) {
        throw new UsageError(
            `No project \`${reference}\` in the documents folder. Name it by its folder under documents/projects/, ` +
                'its id or its Linear URL; a project created since the last pull needs `docs pull` first.',
        );
    }
    return found;
}

/** The short id ending a project URL's slug (`…/project/website-relaunch-8e22b4041b26/updates`). */
function projectSlugId(value: string): string | null {
    return /linear\.app\/[^/]+\/project\/(?:[^/?#]*-)?([0-9a-f]+)(?:[/?#]|$)/.exec(value)?.[1] ?? null;
}

/** The name of the project's folder, from where the mirror keeps its overview. */
function projectFolder(state: SyncState, projectId: string): string | null {
    const overview = state.files[projectId];
    return overview?.kind === 'overview' ? basename(dirname(overview.path)) : null;
}
