import { assertNever } from '@nzyme/utils/assertNever.js';

import type {
    LinearContainer,
    LinearDocumentMeta,
    LinearDocumentPlacement,
    LinearProjectMeta,
    LinearViewer,
} from '../backend/LinearDocsBackend.js';
import { pickFreeName, slugify } from '../doc/naming.js';
import { fileKey } from '../state/StateStore.js';
import type { FileKind } from '../state/StateStore.js';

/** The folder of the viewer's own private documents. */
export const PRIVATE_FOLDER = 'private';
/** The folder of workspace-level documents. */
export const WORKSPACE_FOLDER = 'workspace';
/** Where a document in a kind of container the sync does not know goes. */
export const OTHER_FOLDER = 'other';
/** The generated map of every file, at the top of the documents folder. */
export const INDEX_FILE = 'INDEX.md';
/** A project folder's own files, never taken by a document's name. */
export const PROJECT_FILES = ['overview.md', 'updates.md', 'comments.md'] as const;

/** Where one mirrored file goes, and what the index says about it. */
export interface LayoutEntry {
    /** `fileKey(kind, id)`. */
    key: string;
    kind: FileKind;
    id: string;
    /** Relative to the documents folder. */
    path: string;
    title: string;
    /** Where the record lives in Linear, in words: `Private`, `Project Website`, `Workspace, page of Meetings`. */
    place: string;
    url: string;
}

export interface Layout {
    /** By key. */
    entries: Map<string, LayoutEntry>;
    /** Folder (relative) to where a new file put in it is created; a folder missing here names no container. */
    folders: Map<string, LinearDocumentPlacement>;
}

export interface ComputeLayoutParams {
    viewer: LinearViewer;
    documents: LinearDocumentMeta[];
    projects: LinearProjectMeta[];
}

interface ContainerFolder {
    container: LinearContainer;
    /** Orders containers whose folders would share a name: the older keeps it. */
    order: string;
    base: string;
}

/**
 * Computes every file's path from where its record lives in Linear, never from where the file is now: a container
 * kind maps to a folder, a page sits in a folder named like its parent's file, and a name is the slug of the title.
 * Of two records with the same name, the older keeps it and the newer gets `-2`, so a new record never renames an
 * old one. Every project has a folder holding `overview.md`, `updates.md` and `comments.md`.
 * @__NO_SIDE_EFFECTS__
 */
export function computeLayout(params: ComputeLayoutParams): Layout {
    const { viewer } = params;
    const entries = new Map<string, LayoutEntry>();
    const folders = new Map<string, LinearDocumentPlacement>([
        [PRIVATE_FOLDER, { kind: 'container', container: personal(viewer) }],
        [WORKSPACE_FOLDER, { kind: 'container', container: { kind: 'workspace' } }],
    ]);
    const projectNames = new Map(params.projects.map(project => [project.id, project.name]));
    const containerFolders = assignContainerFolders(params, projectNames);

    for (const project of params.projects) {
        const folder = containerFolders.get(
            containerKey({ kind: 'project', id: project.id, name: project.name }),
        )?.path;
        if (folder == null) {
            continue;
        }
        const place = `Project ${project.name}`;
        const add = (kind: FileKind, name: string, title: string, url: string) => {
            const key = fileKey(kind, project.id);
            entries.set(key, { key, kind, id: project.id, path: `${folder}/${name}`, title, place, url });
        };
        add('overview', 'overview.md', project.name, project.url);
        add('updates', 'updates.md', `${project.name}: updates`, `${project.url}/updates`);
        add('comments', 'comments.md', `${project.name}: comments`, project.url);
    }

    const byId = new Map(params.documents.map(document => [document.id, document]));
    const children = new Map<string | null, LinearDocumentMeta[]>();
    for (const document of params.documents) {
        // A page whose parent the viewer cannot see sits in its container like any document.
        const parent = document.parentId != null && byId.has(document.parentId) ? document.parentId : null;
        children.set(parent, [...(children.get(parent) ?? []), document]);
    }

    const topLevel = new Map<string, LinearDocumentMeta[]>();
    for (const document of children.get(null) ?? []) {
        const folder = containerFolders.get(containerKey(document.container))?.path;
        if (folder != null) {
            topLevel.set(folder, [...(topLevel.get(folder) ?? []), document]);
        }
    }
    for (const [folder, documents] of topLevel) {
        const reserved: string[] = folder.startsWith('projects/') ? [...PROJECT_FILES] : [];
        placeSiblings(folder, documents, reserved, null);
    }
    for (const { path, container } of containerFolders.values()) {
        if (isCreatable(container, viewer)) {
            folders.set(path, { kind: 'container', container });
        }
    }
    return { entries, folders };

    function placeSiblings(
        folder: string,
        siblings: LinearDocumentMeta[],
        reserved: string[],
        parent: LinearDocumentMeta | null,
    ) {
        const taken = [...reserved];
        for (const document of siblings.toSorted(byAge)) {
            const name = pickFreeName(slugify(document.title), taken, '.md');
            taken.push(name);
            const path = `${folder}/${name}`;
            const key = fileKey('document', document.id);
            const place = containerPlace(document.container, viewer, projectNames);
            entries.set(key, {
                key,
                kind: 'document',
                id: document.id,
                path,
                title: document.title,
                place: parent == null ? place : `${place}, page of ${parent.title}`,
                url: document.url,
            });
            const stem = path.slice(0, -'.md'.length);
            folders.set(stem, { kind: 'page', parentId: document.id });
            placeSiblings(stem, children.get(document.id) ?? [], [], document);
        }
    }
}

interface AssignedFolder {
    path: string;
    container: LinearContainer;
}

/**
 * The folder of every container a document or project lives in. Folders that would share a name (two projects of
 * one name, two people whose names slug alike) are told apart by age, the older keeping the plain name.
 */
function assignContainerFolders(
    params: ComputeLayoutParams,
    projectNames: Map<string, string>,
): Map<string, AssignedFolder> {
    const found = new Map<string, ContainerFolder>();
    for (const project of params.projects) {
        const container: LinearContainer = { kind: 'project', id: project.id, name: project.name };
        found.set(containerKey(container), {
            container,
            order: `${project.createdAt} ${project.id}`,
            base: baseFolder(container, params.viewer, projectNames),
        });
    }
    for (const document of params.documents.toSorted(byAge)) {
        const key = containerKey(document.container);
        if (!found.has(key)) {
            found.set(key, {
                container: document.container,
                order: `${document.createdAt} ${key}`,
                base: baseFolder(document.container, params.viewer, projectNames),
            });
        }
    }

    const result = new Map<string, AssignedFolder>();
    const taken = new Map<string, string[]>();
    for (const [key, folder] of [...found].toSorted(([, a], [, b]) => a.order.localeCompare(b.order))) {
        const slash = folder.base.lastIndexOf('/');
        const parent = slash === -1 ? '' : folder.base.slice(0, slash);
        const siblings = taken.get(parent) ?? [];
        const name = pickFreeName(folder.base.slice(slash + 1), siblings);
        siblings.push(name);
        taken.set(parent, siblings);
        result.set(key, { path: parent === '' ? name : `${parent}/${name}`, container: folder.container });
    }
    return result;
}

function baseFolder(container: LinearContainer, viewer: LinearViewer, projectNames: Map<string, string>): string {
    switch (container.kind) {
        case 'personal':
            return container.userId === viewer.id
                ? PRIVATE_FOLDER
                : `shared-with-me/${slugify(container.userName, 'someone')}`;
        case 'workspace':
            return WORKSPACE_FOLDER;
        case 'team':
            return `teams/${container.key}`;
        case 'project':
            return `projects/${slugify(projectNames.get(container.id) ?? container.name)}`;
        case 'initiative':
            return `initiatives/${slugify(container.name)}`;
        case 'issue':
            return `issues/${container.identifier}`;
        case 'cycle':
            return `cycles/${container.teamKey}-${container.number}`;
        case 'release':
            return `releases/${slugify(container.name)}`;
        case 'other':
            return OTHER_FOLDER;
        default:
            return assertNever(container);
    }
}

/** A new file is created in a container the viewer may write to: never in another person's private space, nor in an unknown kind. */
function isCreatable(container: LinearContainer, viewer: LinearViewer): boolean {
    switch (container.kind) {
        case 'personal':
            return container.userId === viewer.id;
        case 'other':
            return false;
        default:
            return true;
    }
}

function containerPlace(container: LinearContainer, viewer: LinearViewer, projectNames: Map<string, string>): string {
    switch (container.kind) {
        case 'personal':
            return container.userId === viewer.id ? 'Private' : `Private to ${container.userName}, shared with you`;
        case 'workspace':
            return 'Workspace';
        case 'team':
            return `Team ${container.key}`;
        case 'project':
            return `Project ${projectNames.get(container.id) ?? container.name}`;
        case 'initiative':
            return `Initiative ${container.name}`;
        case 'issue':
            return `Issue ${container.identifier}`;
        case 'cycle':
            return `Cycle ${container.number} of team ${container.teamKey}`;
        case 'release':
            return `Release ${container.name}`;
        case 'other':
            return 'A place the sync does not know';
        default:
            return assertNever(container);
    }
}

/** One key per container: its kind and id. */
function containerKey(container: LinearContainer): string {
    switch (container.kind) {
        case 'personal':
            return `personal:${container.userId}`;
        case 'workspace':
        case 'other':
            return container.kind;
        default:
            return `${container.kind}:${container.id}`;
    }
}

function personal(viewer: LinearViewer): LinearContainer {
    return { kind: 'personal', userId: viewer.id, userName: viewer.name };
}

function byAge(a: LinearDocumentMeta, b: LinearDocumentMeta): number {
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}
