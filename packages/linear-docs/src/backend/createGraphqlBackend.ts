import { requestLinearGraphql } from '@nzyme/linear/utils/requestLinearGraphql.js';
import type { LinearGraphqlResponse, RequestLinearGraphqlParams } from '@nzyme/linear/utils/requestLinearGraphql.js';
import { assertNever } from '@nzyme/utils/assertNever.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { LinearApiError, LinearNetworkError, LinearRateLimitError } from './errors.js';
import type {
    CreateLinearDocumentParams,
    CreateLinearProjectCommentParams,
    CreateLinearProjectUpdateParams,
    LinearContainer,
    LinearCreatedEntry,
    LinearDocsBackend,
    LinearDocument,
    LinearDocumentMeta,
    LinearProject,
    LinearProjectComment,
    LinearProjectMeta,
    LinearProjectStatus,
    LinearProjectStatusType,
    LinearProjectUpdate,
    LinearViewer,
    ListLinearChangesParams,
    ListLinearProjectEntriesParams,
    SetLinearProjectStatusParams,
    TouchLinearDocumentParams,
    UpdateLinearDocumentParams,
    UpdateLinearProjectParams,
} from './LinearDocsBackend.js';

export interface CreateGraphqlBackendOptions {
    /** The `Authorization` header value, asked for before each request so a refreshed token is picked up. */
    authorization: () => Promise<string>;
    /** Epoch milliseconds no request runs past; unset, only the per-request timeout applies. */
    deadline?: number;
    /** Sends one request; `requestLinearGraphql` by default. For tests. */
    request?: (params: RequestLinearGraphqlParams) => Promise<LinearGraphqlResponse>;
    now?: () => number;
}

/** Longest a single request may take, so one hung request cannot eat a hook's whole budget. */
const REQUEST_TIMEOUT_MS = 20 * 1000;
const PAGE_SIZE = 100;
/** Bodies are fetched in smaller pages: a page of long documents is heavy. */
const BODY_PAGE_SIZE = 25;

const DOCUMENT_META = `
    id title createdAt updatedAt url isWorkspaceLevel
    personalUser { id name }
    team { id key }
    project { id name }
    initiative { id name }
    issue { id identifier }
    cycle { id number team { key } }
    release { id name }
    parentDocument { id }
`;
const DOCUMENT_FULL = `${DOCUMENT_META} content color updatedBy { name }`;
const PROJECT_META = 'id name createdAt updatedAt url';
const PROJECT_FULL = `${PROJECT_META} content lead { id } labels { nodes { name } }`;
/** What a document's icon is set to for a moment; the second when the document already has the first. */
const TOUCH_COLORS = ['#5e6ad2', '#26b5ce'] as const;
const STATUS_TYPES: readonly LinearProjectStatusType[] = [
    'backlog',
    'planned',
    'started',
    'paused',
    'completed',
    'canceled',
];
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';

/**
 * The sync's backend over Linear's GraphQL API. A rate-limited request throws `LinearRateLimitError` at once, never
 * retried: the next hook run tries again. An unreachable Linear or a request out of time throws `LinearNetworkError`;
 * any other HTTP or GraphQL error throws `LinearApiError`. Listings follow every page, so they are complete or throw.
 * @__NO_SIDE_EFFECTS__
 */
export function createGraphqlBackend(options: CreateGraphqlBackendOptions): LinearDocsBackend {
    const request = options.request ?? requestLinearGraphql;
    const now = options.now ?? Date.now;

    return {
        viewer,
        listDocuments,
        getDocuments,
        createDocument,
        updateDocument,
        touchDocument,
        listProjects,
        getProjects,
        updateProject,
        listProjectUpdates,
        listProjectComments,
        listProjectStatuses,
        createProjectUpdate,
        setProjectStatus,
        createProjectComment,
    };

    async function viewer(): Promise<LinearViewer> {
        const data = await send('query { viewer { id name organization { id } } }', {});
        const user = field(data, 'viewer');
        return {
            id: text(user, 'id'),
            name: text(user, 'name'),
            organizationId: text(field(user, 'organization'), 'id'),
        };
    }

    async function listDocuments(params: ListLinearChangesParams = {}): Promise<LinearDocumentMeta[]> {
        const nodes = await paginate('documents', 'DocumentFilter', DOCUMENT_META, changedFilter(params), PAGE_SIZE);
        return nodes.map(readDocumentMeta);
    }

    async function getDocuments(ids: string[]): Promise<LinearDocument[]> {
        if (ids.length === 0) {
            return [];
        }
        const nodes = await paginate('documents', 'DocumentFilter', DOCUMENT_FULL, { id: { in: ids } }, BODY_PAGE_SIZE);
        return nodes.map(readDocument);
    }

    async function createDocument(params: CreateLinearDocumentParams): Promise<LinearDocument> {
        const input: Record<string, unknown> = { id: params.id, title: params.title, content: params.content };
        const { placement } = params;
        if (placement.kind === 'page') {
            input['parentDocumentId'] = placement.parentId;
        } else {
            Object.assign(input, await containerInput(placement.container));
        }
        const data = await send(
            `mutation ($input: DocumentCreateInput!) { documentCreate(input: $input) { document { ${DOCUMENT_FULL} } } }`,
            { input },
        );
        return readDocument(field(field(data, 'documentCreate'), 'document'));
    }

    async function updateDocument(params: UpdateLinearDocumentParams): Promise<LinearDocument> {
        const data = await send(
            `mutation ($id: String!, $input: DocumentUpdateInput!) {
                documentUpdate(id: $id, input: $input) { document { ${DOCUMENT_FULL} } }
            }`,
            { id: params.id, input: { title: params.title, content: params.content } },
        );
        return readDocument(field(field(data, 'documentUpdate'), 'document'));
    }

    async function touchDocument(params: TouchLinearDocumentParams): Promise<string> {
        // Two updates in one request: GraphQL runs a request's mutations one after the other.
        let data: unknown;
        try {
            data = await send(
                `mutation ($id: String!, $other: String!, $color: String) {
                    other: documentUpdate(id: $id, input: { color: $other }) { success }
                    back: documentUpdate(id: $id, input: { color: $color }) { document { updatedAt } }
                }`,
                {
                    id: params.id,
                    other: params.color === TOUCH_COLORS[0] ? TOUCH_COLORS[1] : TOUCH_COLORS[0],
                    color: params.color,
                },
            );
        } catch (error) {
            // The first update may have landed without the second: setting the colour again is harmless either way.
            await send(
                `mutation ($id: String!, $color: String) {
                    documentUpdate(id: $id, input: { color: $color }) { success }
                }`,
                { id: params.id, color: params.color },
            ).catch(() => undefined);
            throw error;
        }
        return text(field(field(data, 'back'), 'document'), 'updatedAt');
    }

    async function listProjects(params: ListLinearChangesParams = {}): Promise<LinearProjectMeta[]> {
        const nodes = await paginate('projects', 'ProjectFilter', PROJECT_META, changedFilter(params), PAGE_SIZE);
        return nodes.map(readProjectMeta);
    }

    async function getProjects(ids: string[]): Promise<LinearProject[]> {
        if (ids.length === 0) {
            return [];
        }
        const nodes = await paginate('projects', 'ProjectFilter', PROJECT_FULL, { id: { in: ids } }, BODY_PAGE_SIZE);
        return nodes.map(readProject);
    }

    async function updateProject(params: UpdateLinearProjectParams): Promise<LinearProject> {
        const data = await send(
            `mutation ($id: String!, $input: ProjectUpdateInput!) {
                projectUpdate(id: $id, input: $input) { project { ${PROJECT_FULL} } }
            }`,
            { id: params.id, input: { content: params.content } },
        );
        return readProject(field(field(data, 'projectUpdate'), 'project'));
    }

    async function listProjectUpdates(params: ListLinearProjectEntriesParams = {}): Promise<LinearProjectUpdate[]> {
        const nodes = await paginate(
            'projectUpdates',
            'ProjectUpdateFilter',
            'id body health createdAt updatedAt url user { name } project { id }',
            entriesFilter(params),
            PAGE_SIZE,
        );
        return nodes.map(node => ({
            id: text(node, 'id'),
            projectId: text(field(node, 'project'), 'id'),
            body: text(node, 'body'),
            health: text(node, 'health'),
            author: optionalText(field(node, 'user'), 'name') ?? 'someone',
            createdAt: text(node, 'createdAt'),
            updatedAt: text(node, 'updatedAt'),
            url: text(node, 'url'),
        }));
    }

    async function listProjectComments(params: ListLinearProjectEntriesParams = {}): Promise<LinearProjectComment[]> {
        const nodes = await paginate(
            'comments',
            'CommentFilter',
            'id body createdAt updatedAt url projectId parentId user { name } externalUser { name }',
            // Comments on a project, not on an issue or a document.
            { project: { null: false }, ...entriesFilter(params) },
            PAGE_SIZE,
        );
        return nodes.map(node => ({
            id: text(node, 'id'),
            projectId: text(node, 'projectId'),
            parentId: optionalText(node, 'parentId'),
            body: text(node, 'body'),
            author:
                optionalText(field(node, 'user'), 'name') ??
                optionalText(field(node, 'externalUser'), 'name') ??
                'someone',
            createdAt: text(node, 'createdAt'),
            updatedAt: text(node, 'updatedAt'),
            url: text(node, 'url'),
        }));
    }

    async function listProjectStatuses(): Promise<LinearProjectStatus[]> {
        const nodes = await paginate('projectStatuses', null, 'id name type', {}, PAGE_SIZE);
        return nodes.map(node => ({ id: text(node, 'id'), name: text(node, 'name'), type: statusType(node) }));
    }

    async function createProjectUpdate(params: CreateLinearProjectUpdateParams): Promise<LinearCreatedEntry> {
        const data = await send(
            `mutation ($input: ProjectUpdateCreateInput!) {
                projectUpdateCreate(input: $input) { projectUpdate { id url } }
            }`,
            { input: { projectId: params.projectId, body: params.body, health: params.health } },
        );
        return readCreated(field(field(data, 'projectUpdateCreate'), 'projectUpdate'));
    }

    async function setProjectStatus(params: SetLinearProjectStatusParams): Promise<void> {
        await send(
            `mutation ($id: String!, $input: ProjectUpdateInput!) {
                projectUpdate(id: $id, input: $input) { success }
            }`,
            { id: params.projectId, input: { statusId: params.statusId } },
        );
    }

    async function createProjectComment(params: CreateLinearProjectCommentParams): Promise<LinearCreatedEntry> {
        const data = await send(
            `mutation ($input: CommentCreateInput!) { commentCreate(input: $input) { comment { id url } } }`,
            { input: { projectId: params.projectId, body: params.body } },
        );
        return readCreated(field(field(data, 'commentCreate'), 'comment'));
    }

    /** The create input naming the container; a workspace document needs the workspace's id. */
    async function containerInput(container: LinearContainer): Promise<Record<string, string>> {
        switch (container.kind) {
            case 'personal':
                return { personalUserId: container.userId };
            case 'workspace':
                return { parentOrganizationId: (await viewer()).organizationId };
            case 'team':
                return { teamId: container.id };
            case 'project':
                return { projectId: container.id };
            case 'initiative':
                return { initiativeId: container.id };
            case 'issue':
                return { issueId: container.id };
            case 'cycle':
                return { cycleId: container.id };
            case 'release':
                return { releaseId: container.id };
            case 'other':
                throw new Error('A document cannot be created in a container the sync does not know');
            default:
                return assertNever(container);
        }
    }

    /** Every node of a connection, page after page; `filterType` is `null` for a connection that takes no filter. */
    async function paginate(
        connection: string,
        filterType: string | null,
        fields: string,
        filter: Record<string, unknown>,
        pageSize: number,
    ): Promise<unknown[]> {
        const query =
            filterType == null
                ? `query ($after: String) {
                    ${connection}(first: ${pageSize}, after: $after) { nodes { ${fields} } ${PAGE_INFO} }
                }`
                : `query ($filter: ${filterType}, $after: String) {
                    ${connection}(filter: $filter, first: ${pageSize}, after: $after) { nodes { ${fields} } ${PAGE_INFO} }
                }`;
        const nodes: unknown[] = [];
        let after: string | null = null;
        for (;;) {
            const page = field(await send(query, filterType == null ? { after } : { filter, after }), connection);
            nodes.push(...list(page, 'nodes'));
            const pageInfo = field(page, 'pageInfo');
            if (field(pageInfo, 'hasNextPage') !== true) {
                return nodes;
            }
            after = text(pageInfo, 'endCursor');
        }
    }

    /** Sends one request, within the per-request timeout and the deadline. */
    async function send(query: string, variables: Record<string, unknown>): Promise<unknown> {
        const timeout = Math.min(REQUEST_TIMEOUT_MS, (options.deadline ?? Number.POSITIVE_INFINITY) - now());
        if (timeout <= 0) {
            throw new LinearNetworkError(new Error('the run is out of time'));
        }
        // Outside the try: a sign-in that is needed is not a network failure.
        const authorization = await options.authorization();
        let response: LinearGraphqlResponse;
        try {
            response = await request({ authorization, query, variables, signal: AbortSignal.timeout(timeout) });
        } catch (error) {
            throw new LinearNetworkError(error);
        }
        if (isRateLimited(response)) {
            throw new LinearRateLimitError();
        }
        if (!response.ok || response.errors.length > 0 || response.data == null) {
            throw new LinearApiError(response.status, response.errors);
        }
        return response.data;
    }
}

function changedFilter(params: ListLinearChangesParams): Record<string, unknown> {
    return params.updatedAfter == null ? {} : { updatedAt: { gt: params.updatedAfter } };
}

function entriesFilter(params: ListLinearProjectEntriesParams): Record<string, unknown> {
    return {
        ...changedFilter(params),
        ...(params.projectIds == null ? {} : { project: { id: { in: params.projectIds } } }),
    };
}

function isRateLimited(response: LinearGraphqlResponse): boolean {
    return response.status === 429 || response.errors.some(message => /rate ?limit/i.test(message));
}

function readDocumentMeta(node: unknown): LinearDocumentMeta {
    return {
        id: text(node, 'id'),
        title: text(node, 'title'),
        container: readContainer(node),
        parentId: optionalText(field(node, 'parentDocument'), 'id'),
        createdAt: text(node, 'createdAt'),
        updatedAt: text(node, 'updatedAt'),
        url: text(node, 'url'),
    };
}

function readDocument(node: unknown): LinearDocument {
    return {
        ...readDocumentMeta(node),
        content: optionalText(node, 'content') ?? '',
        updatedBy: optionalText(field(node, 'updatedBy'), 'name') ?? 'someone',
        color: optionalText(node, 'color'),
    };
}

/** The one container a document names; the more specific ones first, as a cycle's document names its team too. */
function readContainer(node: unknown): LinearContainer {
    const issue = field(node, 'issue');
    if (issue != null) {
        return { kind: 'issue', id: text(issue, 'id'), identifier: text(issue, 'identifier') };
    }
    const cycle = field(node, 'cycle');
    if (cycle != null) {
        return {
            kind: 'cycle',
            id: text(cycle, 'id'),
            teamKey: text(field(cycle, 'team'), 'key'),
            number: numberOf(cycle, 'number'),
        };
    }
    const release = field(node, 'release');
    if (release != null) {
        return { kind: 'release', id: text(release, 'id'), name: text(release, 'name') };
    }
    const project = field(node, 'project');
    if (project != null) {
        return { kind: 'project', id: text(project, 'id'), name: text(project, 'name') };
    }
    const initiative = field(node, 'initiative');
    if (initiative != null) {
        return { kind: 'initiative', id: text(initiative, 'id'), name: text(initiative, 'name') };
    }
    const team = field(node, 'team');
    if (team != null) {
        return { kind: 'team', id: text(team, 'id'), key: text(team, 'key') };
    }
    const user = field(node, 'personalUser');
    if (user != null) {
        return { kind: 'personal', userId: text(user, 'id'), userName: text(user, 'name') };
    }
    if (field(node, 'isWorkspaceLevel') === true) {
        return { kind: 'workspace' };
    }
    return { kind: 'other' };
}

function readProjectMeta(node: unknown): LinearProjectMeta {
    return {
        id: text(node, 'id'),
        name: text(node, 'name'),
        createdAt: text(node, 'createdAt'),
        updatedAt: text(node, 'updatedAt'),
        url: text(node, 'url'),
    };
}

function readProject(node: unknown): LinearProject {
    return {
        ...readProjectMeta(node),
        content: optionalText(node, 'content') ?? '',
        leadId: optionalText(field(node, 'lead'), 'id'),
        labels: list(field(node, 'labels'), 'nodes').map(label => text(label, 'name')),
    };
}

function readCreated(node: unknown): LinearCreatedEntry {
    return { id: text(node, 'id'), url: text(node, 'url') };
}

function statusType(node: unknown): LinearProjectStatusType {
    const type = text(node, 'type');
    const known = STATUS_TYPES.find(candidate => candidate === type);
    if (known == null) {
        throw new LinearApiError(200, [`Linear's answer has an unknown project status type \`${type}\``]);
    }
    return known;
}

function field(value: unknown, key: string): unknown {
    return isPlainObject(value) ? value[key] : undefined;
}

function text(value: unknown, key: string): string {
    const result = field(value, key);
    if (typeof result !== 'string') {
        throw new LinearApiError(200, [`Linear's answer has no text \`${key}\``]);
    }
    return result;
}

function optionalText(value: unknown, key: string): string | null {
    const result = field(value, key);
    return typeof result === 'string' ? result : null;
}

function numberOf(value: unknown, key: string): number {
    const result = field(value, key);
    if (typeof result !== 'number') {
        throw new LinearApiError(200, [`Linear's answer has no number \`${key}\``]);
    }
    return result;
}

function list(value: unknown, key: string): unknown[] {
    const result = field(value, key);
    if (!Array.isArray(result)) {
        throw new LinearApiError(200, [`Linear's answer has no list \`${key}\``]);
    }
    return result;
}
