import { LinearApiError } from './errors.js';
import type {
    LinearContainer,
    LinearDocsBackend,
    LinearDocument,
    LinearProject,
    LinearProjectComment,
    LinearProjectEntriesFilter,
    LinearProjectUpdate,
    LinearViewer,
} from './LinearDocsBackend.js';

export interface FakeLinearOptions {
    /** What Linear does to Markdown it stores; the identity by default. */
    normalizeContent?: (content: string) => string;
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

interface FakeDocument extends LinearDocument {
    sharedWith: string[];
}

const ORGANIZATION_ID = 'org-fake';

/**
 * An in-memory Linear behind the `LinearDocsBackend` interface, for the sync's tests: users, documents in every
 * container kind with per-person visibility of private ones, projects with their updates and comments, archive,
 * a clock that moves one second per change, Markdown normalisation and injected failures. As in Linear, a document's
 * `updatedAt` moves with its title or place, never with its text alone.
 * @__NO_SIDE_EFFECTS__
 */
export function fakeLinear(options: FakeLinearOptions = {}) {
    const normalize = options.normalizeContent ?? ((content: string) => content);
    let clock = Date.parse('2026-01-01T00:00:00.000Z');
    let sequence = 0;
    const users: FakeUser[] = [];
    const documents = new Map<string, FakeDocument>();
    const archived = new Set<string>();
    const projects = new Map<string, LinearProject>();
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

    function addProject(name: string, content = ''): LinearProject {
        const id = crypto.randomUUID();
        const time = tick();
        const project = {
            id,
            name,
            createdAt: time,
            updatedAt: time,
            url: `https://linear.app/fake/project/${id}`,
            content,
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

    function addProjectUpdate(projectId: string, body: string, by: FakeUser): LinearProjectUpdate {
        const time = tick();
        const id = nextId('update');
        const update = {
            id,
            projectId,
            body,
            health: 'onTrack',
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
            async listDocuments(filter) {
                await call('listDocuments');
                return visible()
                    .filter(document => filter.updatedAfter == null || document.updatedAt > filter.updatedAfter)
                    .map(({ content: _content, updatedBy: _updatedBy, sharedWith: _sharedWith, ...meta }) => meta);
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
            async listProjects(filter) {
                await call('listProjects');
                return [...projects.values()]
                    .filter(project => filter.updatedAfter == null || project.updatedAt > filter.updatedAfter)
                    .map(({ content: _content, ...meta }) => meta);
            },
            async getProjects(ids) {
                await call('getProjects');
                return [...projects.values()]
                    .filter(project => ids.includes(project.id))
                    .map(project => ({ ...project }));
            },
            async listProjectUpdates(filter) {
                await call('listProjectUpdates');
                return updates.filter(entry => matches(entry, filter));
            },
            async listProjectComments(filter) {
                await call('listProjectComments');
                return comments.filter(entry => matches(entry, filter));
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

    function matches(entry: { projectId: string; updatedAt: string }, filter: LinearProjectEntriesFilter) {
        return (
            (filter.updatedAfter == null || entry.updatedAt > filter.updatedAfter) &&
            (filter.projectIds == null || filter.projectIds.includes(entry.projectId))
        );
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

/** The fake Linear `fakeLinear` returns. */
export type FakeLinear = ReturnType<typeof fakeLinear>;
