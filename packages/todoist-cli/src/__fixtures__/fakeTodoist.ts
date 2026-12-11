/**
 * A recording fake of the Todoist API: it answers each request by `METHOD /path` from canned routes,
 * for running the client and the commands in-process.
 */
import type { TodoistTask } from '../TodoistTypes.js';

/** A request the fake received. */
export interface FakeTodoistRequest {
    method: string;
    path: string;
    query: URLSearchParams;
    headers: Headers;
    /** The parsed JSON body; `undefined` when there was none. */
    body: unknown;
}

/** A canned answer: `json` is sent as JSON; without it the body is empty (a 204). */
export interface FakeTodoistResponse {
    /** 200 when omitted, 204 when there is no body either. */
    status?: number;
    json?: unknown;
}

/** An answer computed from the request, e.g. one page chosen by `cursor`. */
export type FakeTodoistHandler = (request: FakeTodoistRequest) => FakeTodoistResponse;

/** A running {@link startFakeTodoist}. */
export interface FakeTodoist {
    /** The API origin to give the commands as `baseUrl`. */
    baseUrl: string;
    /** Every request received, in order. */
    requests: FakeTodoistRequest[];
    stop(): Promise<void>;
}

/**
 * Starts the fake on a free port. Routes are keyed `METHOD /path` (`GET /api/v1/tasks/t1`); any other
 * request gets a 404 with a Todoist-shaped error body.
 */
export function startFakeTodoist(routes: Record<string, FakeTodoistResponse | FakeTodoistHandler>): FakeTodoist {
    const requests: FakeTodoistRequest[] = [];
    const server = Bun.serve({ port: 0, fetch: answer });

    return {
        baseUrl: server.url.origin,
        requests,
        stop: () => server.stop(true),
    };

    async function answer(request: Request) {
        const url = new URL(request.url);
        const text = await request.text();
        const received: FakeTodoistRequest = {
            method: request.method,
            path: url.pathname,
            query: url.searchParams,
            headers: request.headers,
            body: text ? JSON.parse(text) : undefined,
        };
        requests.push(received);

        const route = routes[`${received.method} ${received.path}`];
        if (!route) {
            return Response.json({ error: 'Task not found', http_code: 404 }, { status: 404 });
        }

        const response = typeof route === 'function' ? route(received) : route;
        if (response.json !== undefined) {
            return Response.json(response.json, { status: response.status ?? 200 });
        }

        return new Response(null, { status: response.status ?? 204 });
    }
}

/** The URL of a port nothing listens on, for a refused connection. */
export async function getClosedTodoistUrl(): Promise<string> {
    const server = Bun.serve({ port: 0, fetch: () => new Response() });
    const url = server.url.origin;
    await server.stop(true);
    return url;
}

/** A task as the API returns it, open and without a due date unless `overrides` say otherwise. */
export function fakeTodoistTask(overrides: Partial<TodoistTask> = {}): TodoistTask {
    return {
        id: 't1',
        project_id: 'inbox',
        section_id: null,
        parent_id: null,
        content: 'Buy milk',
        description: '',
        priority: 1,
        labels: [],
        due: null,
        checked: false,
        added_at: '2026-12-01T10:00:00Z',
        completed_at: null,
        ...overrides,
    };
}
