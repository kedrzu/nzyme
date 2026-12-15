import { LinearApiError } from './errors.js';
import type {
    LinearContainer,
    LinearDocsBackend,
    LinearDocument,
    LinearProject,
    LinearProjectComment,
    LinearProjectStatus,
    LinearProjectUpdate,
    LinearViewer,
    ListLinearChangesParams,
    ListLinearProjectEntriesParams,
} from './LinearDocsBackend.js';

export interface FakeLinearOptions {
    /** What Linear does to Markdown it stores; the identity by default. */
    normalizeContent?: (content: string) => string;
    /** The kinds of project status the workspace has; every kind by default. */
    projectStatusTypes?: string[];
}

export interface FakeUser {
    id: string;
    name: string;
}

export interface AddFakeDocumentParams {
    title: string;
    content?: string;
    /** Ignored for a page, which lives in its parent's container. */
    container?: LinearContainer;
    parentId?: string;
    by: FakeUser;
}

export interface EditFakeDocumentParams {
    title?: string;
    content?: string;
    container?: LinearContainer;
    /** `null` takes a page out from under its parent. */
    parentId?: string | null;
    by: FakeUser;
}

export interface AddFakeProjectParams {
    content?: string;
    lead?: FakeUser;
    labels?: string[];
}

/** A document as the fake keeps it: with the people it is shared with. */
export interface FakeDocument extends LinearDocument {
    sharedWith: string[];
}

/** A project as the fake keeps it: with the status a project update set. */
export interface FakeProject extends LinearProject {
    statusId: string | null;
}

const ORGANIZATION_ID = 'org-fake';

/**
 * An in-memory Linear behind the `LinearDocsBackend` interface, for the sync's tests: users, documents in every
 * container kind with per-person visibility of private ones, projects with their leads, labels, statuses, updates and
 * comments, archive, a clock that moves one second per change, Markdown normalisation and injected failures. As in
 * Linear, a document's `updatedAt` moves with its title, place or colour, never with its text alone; a project's
 * moves with its overview.
 * @__NO_SIDE_EFFECTS__
 */
export function fakeLinear(options: FakeLinearOptions = {}) {
    const normalize = options.normalizeContent ?? ((content: string) => content);
    let clock = Date.parse('2026-01-01T00:00:00.000Z');
    let sequence = 0;
    const users: FakeUser[] = [];
    const documents = new Map<string, FakeDocument>();
    const archived = new Set<string>();
    const projects = new Map<string, FakeProject>();
    const statuses: LinearProjectStatus[] = (
        options.projectStatusTypes ?? ['backlog', 'planned', 'started', 'paused', 'completed', 'canceled']
    ).map(type => ({ id: `status-${type}`, type, name: type }));
    const updates: LinearProjectUpdate[] = [];
    const comments: LinearProjectComment[] = [];
    const failures = new Map<keyof LinearDocsBackend, Error>();
    /** Every backend call, by method name. */
    const requests: (keyof LinearDocsBackend)[] = [];

    return {
        requests,
        addUser,
        addDocument,
        editDocument,
        archiveDocument,
        shareDocument,
        document: (id: string) => documents.get(id),
        addProject,
        editProject,
        project: (id: string) => projects.get(id),
        addProjectUpdate,
        addProjectComment,
        failNext,
        backendAs,
    };

    function addUser(name: string): FakeUser {
        const user = { id: nextId('user'), name };
        users.push(user);
        return user;
    }

    function addDocument(params: AddFakeDocumentParams): LinearDocument {
        const id = crypto.randomUUID();
        const time = tick();
        const document: FakeDocument = {
            id,
            title: params.title,
            container: containerFor(params.parentId, params.container),
            parentId: params.parentId ?? null,
            createdAt: time,
            updatedAt: time,
            url: `https://linear.app/fake/document/${id}`,
            content: normalize(params.content ?? ''),
            updatedBy: params.by.name,
            color: null,
            sharedWith: [],
        };
        documents.set(id, document);
        return structuredClone(document);
    }

    function editDocument(id: string, params: EditFakeDocumentParams): void {
        const document = documents.get(id);
        if (document == null) {
            throw new Error(`No document ${id}`);
        }
        const parentId = params.parentId === undefined ? document.parentId : params.parentId;
        const edited: FakeDocument = {
            ...document,
            title: params.title ?? document.title,
            content: params.content == null ? document.content : normalize(params.content),
            parentId,
            container: params.container ?? (parentId == null ? document.container : containerFor(parentId)),
            updatedBy: params.by.name,
        };
        documents.set(id, { ...edited, updatedAt: movesUpdatedAt(document, edited) ? tick() : document.updatedAt });
    }

    function archiveDocument(id: string): void {
        archived.add(id);
    }

    function shareDocument(id: string, user: FakeUser): void {
        documents.get(id)?.sharedWith.push(user.id);
    }

    function addProject(name: string, params: AddFakeProjectParams = {}): FakeProject {
        const id = crypto.randomUUID();
        const time = tick();
        const project: FakeProject = {
            id,
            name,
            createdAt: time,
            updatedAt: time,
            url: `https://linear.app/fake/project/${slugOf(name)}-${id.replaceAll('-', '').slice(0, 12)}`,
            content: params.content ?? '',
            leadId: params.lead?.id ?? null,
            labels: params.labels ?? [],
            statusId: null,
        };
        projects.set(id, project);
        return structuredClone(project);
    }

    function editProject(id: string, change: { name?: string; content?: string }): void {
        const project = projects.get(id);
        if (project == null) {
            throw new Error(`No project ${id}`);
        }
        projects.set(id, { ...project, ...change, updatedAt: tick() });
    }

    function addProjectUpdate(projectId: string, body: string, by: FakeUser, health = 'onTrack'): LinearProjectUpdate {
        const time = tick();
        const id = nextId('update');
        const update = {
            id,
            projectId,
            body,
            health,
            author: by.name,
            createdAt: time,
            updatedAt: time,
            url: `https://linear.app/fake/update/${id}`,
        };
        updates.push(update);
        return update;
    }

    function addProjectComment(projectId: string, body: string, by: FakeUser): LinearProjectComment {
        const time = tick();
        const id = nextId('comment');
        const comment = {
            id,
            projectId,
            parentId: null,
            body,
            author: by.name,
            createdAt: time,
            updatedAt: time,
            url: `https://linear.app/fake/comment/${id}`,
        };
        comments.push(comment);
        return comment;
    }

    /** The next call of `method` throws `error` instead of answering. */
    function failNext(method: keyof LinearDocsBackend, error: Error): void {
        failures.set(method, error);
    }

    /** The backend as `user` sees Linear. */
    function backendAs(user: FakeUser): LinearDocsBackend {
        return {
            async viewer() {
                await call('viewer');
                const viewer: LinearViewer = { ...user, organizationId: ORGANIZATION_ID };
                return viewer;
            },
            async listDocuments(params) {
                await call('listDocuments');
                return visible()
                    .filter(document => changedSince(document, params))
                    .map(
                        ({
                            content: _content,
                            updatedBy: _updatedBy,
                            color: _color,
                            sharedWith: _sharedWith,
                            ...meta
                        }) => meta,
                    );
            },
            async getDocuments(ids) {
                await call('getDocuments');
                return visible()
                    .filter(document => ids.includes(document.id))
                    .map(({ sharedWith: _sharedWith, ...document }) => document);
            },
            async createDocument(params) {
                await call('createDocument');
                if (documents.has(params.id)) {
                    throw new LinearApiError(400, ['Entity already exists']);
                }
                const { placement } = params;
                if (placement.kind === 'container') {
                    const { container } = placement;
                    if (container.kind === 'personal' && container.userId !== user.id) {
                        throw new LinearApiError(400, ['Forbidden']);
                    }
                } else if (!isVisible(placement.parentId)) {
                    throw new LinearApiError(400, ['Entity not found: parent document']);
                }
                const time = tick();
                const parentId = placement.kind === 'page' ? placement.parentId : null;
                const document: FakeDocument = {
                    id: params.id,
                    title: params.title,
                    container: placement.kind === 'page' ? containerFor(parentId) : placement.container,
                    parentId,
                    createdAt: time,
                    updatedAt: time,
                    url: `https://linear.app/fake/document/${params.id}`,
                    content: normalize(params.content),
                    updatedBy: user.name,
                    color: null,
                    sharedWith: [],
                };
                documents.set(params.id, document);
                const { sharedWith: _sharedWith, ...result } = document;
                return structuredClone(result);
            },
            async updateDocument(params) {
                await call('updateDocument');
                const document = documents.get(params.id);
                if (document == null || !isVisible(params.id)) {
                    throw new LinearApiError(400, ['Entity not found']);
                }
                const changed: FakeDocument = {
                    ...document,
                    title: params.title,
                    // Linear ignores an empty body.
                    content: params.content === '' ? document.content : normalize(params.content),
                    updatedBy: user.name,
                };
                const updated = {
                    ...changed,
                    updatedAt: movesUpdatedAt(document, changed) ? tick() : document.updatedAt,
                };
                documents.set(params.id, updated);
                const { sharedWith: _sharedWith, ...result } = updated;
                return structuredClone(result);
            },
            async touchDocument(params) {
                await call('touchDocument');
                const document = documents.get(params.id);
                if (document == null || !isVisible(params.id)) {
                    throw new LinearApiError(400, ['Entity not found']);
                }
                const touched = { ...document, color: params.color, updatedAt: tick() };
                documents.set(params.id, touched);
                const { sharedWith: _sharedWith, ...result } = touched;
                return structuredClone(result);
            },
            async listProjects(params) {
                await call('listProjects');
                return [...projects.values()]
                    .filter(project => changedSince(project, params))
                    .map(({ id, name, createdAt, updatedAt, url }) => ({ id, name, createdAt, updatedAt, url }));
            },
            async getProjects(ids) {
                await call('getProjects');
                return [...projects.values()].filter(project => ids.includes(project.id)).map(projectOf);
            },
            async updateProject(params) {
                await call('updateProject');
                const project = projects.get(params.id);
                if (project == null) {
                    throw new LinearApiError(400, ['Entity not found']);
                }
                // Linear ignores an empty overview, and moves `updatedAt` with any other.
                const updated =
                    params.content === ''
                        ? project
                        : { ...project, content: normalize(params.content), updatedAt: tick() };
                projects.set(params.id, updated);
                return projectOf(updated);
            },
            async listProjectUpdates(params) {
                await call('listProjectUpdates');
                return updates.filter(update => isEntryListed(update, params)).map(update => ({ ...update }));
            },
            async listProjectComments(params) {
                await call('listProjectComments');
                return comments.filter(comment => isEntryListed(comment, params)).map(comment => ({ ...comment }));
            },
            async listProjectStatuses() {
                await call('listProjectStatuses');
                return statuses.map(status => ({ ...status }));
            },
            async createProjectUpdate(params) {
                await call('createProjectUpdate');
                requireProject(params.projectId);
                const update = addProjectUpdate(params.projectId, params.body, user, params.health);
                return { id: update.id, url: update.url };
            },
            async setProjectStatus(params) {
                await call('setProjectStatus');
                const project = requireProject(params.projectId);
                if (!statuses.some(status => status.id === params.statusId)) {
                    throw new LinearApiError(400, ['Entity not found: status']);
                }
                projects.set(project.id, { ...project, statusId: params.statusId, updatedAt: tick() });
            },
            async createProjectComment(params) {
                await call('createProjectComment');
                requireProject(params.projectId);
                const comment = addProjectComment(params.projectId, params.body, user);
                return { id: comment.id, url: comment.url };
            },
        };

        function visible() {
            return [...documents.values()]
                .filter(document => isVisible(document.id))
                .map(document => ({ ...document }));
        }

        function isVisible(id: string) {
            const document = documents.get(id);
            if (document == null || archived.has(id)) {
                return false;
            }
            const { container } = document;
            return (
                container.kind !== 'personal' || container.userId === user.id || document.sharedWith.includes(user.id)
            );
        }
    }

    function requireProject(id: string): FakeProject {
        const project = projects.get(id);
        if (project == null) {
            throw new LinearApiError(400, ['Entity not found: project']);
        }
        return project;
    }

    function call(method: keyof LinearDocsBackend): Promise<void> {
        requests.push(method);
        const failure = failures.get(method);
        if (failure != null) {
            failures.delete(method);
            return Promise.reject(failure);
        }
        return Promise.resolve();
    }

    function containerFor(parentId: string | null | undefined, container?: LinearContainer): LinearContainer {
        if (parentId != null) {
            const parent = documents.get(parentId);
            if (parent == null) {
                throw new Error(`No parent document ${parentId}`);
            }
            return parent.container;
        }
        if (container == null) {
            throw new Error('A document needs a container or a parent');
        }
        return container;
    }

    /** As in Linear: a new title or place moves `updatedAt`, a new text alone does not. */
    function movesUpdatedAt(before: FakeDocument, after: FakeDocument) {
        return (
            before.title !== after.title ||
            before.parentId !== after.parentId ||
            JSON.stringify(before.container) !== JSON.stringify(after.container)
        );
    }

    function tick() {
        clock += 1000;
        return new Date(clock).toISOString();
    }

    function nextId(prefix: string) {
        sequence += 1;
        return `${prefix}-${sequence}`;
    }
}

function projectOf({ statusId: _statusId, ...project }: FakeProject): LinearProject {
    return structuredClone(project);
}

function changedSince(record: { updatedAt: string }, params: ListLinearChangesParams = {}): boolean {
    return params.updatedAfter == null || record.updatedAt > params.updatedAfter;
}

function isEntryListed(
    entry: LinearProjectUpdate | LinearProjectComment,
    params: ListLinearProjectEntriesParams = {},
): boolean {
    return changedSince(entry, params) && (params.projectIds == null || params.projectIds.includes(entry.projectId));
}

function slugOf(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** The fake Linear `fakeLinear` returns. */
export type FakeLinear = ReturnType<typeof fakeLinear>;
