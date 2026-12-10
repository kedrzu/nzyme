import { waitFor } from '@nzyme/utils/waitFor.js';

import { FirefliesError } from './FirefliesError.js';

const DEFAULT_ENDPOINT = 'https://api.fireflies.ai/graphql';

/**
 * The longest a rate-limited request waits before retrying. The per-minute limits (30 requests on the
 * Free plan, 10 deletions) clear within a minute; a later `retryAfter` is the daily limit, which
 * waiting inside one command cannot outlast.
 */
const MAX_RATE_LIMIT_WAIT_MS = 65_000;
/** How many times one request is retried after a rate limit before giving up. */
const MAX_RATE_LIMIT_RETRIES = 3;
/** The wait when a rate-limited response names no time to retry at. */
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;

/** Options of {@link createFirefliesClient}. */
export interface FirefliesClientOptions {
    /** The personal API key, or a function returning it; read once per request. */
    apiKey: string | (() => string | Promise<string>);
    /** Defaults to `https://api.fireflies.ai/graphql`. */
    endpoint?: string;
}

/** Params of a {@link FirefliesClient} request. */
export interface FirefliesRequestParams {
    /** The top-level field the document calls; names the operation in errors. */
    operation: string;
    /** The GraphQL document. */
    query: string;
    variables?: Record<string, unknown>;
    /** Error codes that are an expected outcome and return `null`, e.g. `object_not_found`. */
    nullOn?: string[];
}

/** Sends one GraphQL request and returns the `data` field `operation` names, or `null` per `nullOn`. */
export type FirefliesClient = <T>(params: FirefliesRequestParams) => Promise<T | null>;

/**
 * Creates a client for Fireflies' GraphQL API. A rate-limited request (`too_many_requests`) waits
 * until Fireflies' `retryAfter` and is sent again, unless that is more than a minute away. Failures
 * are {@link FirefliesError}s, which never carry the API key.
 * @__NO_SIDE_EFFECTS__
 */
export function createFirefliesClient(options: FirefliesClientOptions): FirefliesClient {
    const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;

    return async function request<T>(params: FirefliesRequestParams): Promise<T | null> {
        const apiKey = typeof options.apiKey === 'function' ? await options.apiKey() : options.apiKey;

        for (let retry = 0; ; retry++) {
            const response = await send(endpoint, apiKey, params);
            const body = await readBody(response);
            const error = body?.errors?.[0];

            if (!error) {
                if (!response.ok || !body?.data) {
                    throw new FirefliesError(`Fireflies ${params.operation} failed with status ${response.status}`, {
                        operation: params.operation,
                        status: response.status,
                        code: null,
                    });
                }

                // The body is the vendor's JSON; T describes the fields the caller's document selected.
                return (body.data[params.operation] ?? null) as T | null;
            }

            const code = error.code ?? error.extensions?.code ?? null;
            if (code !== null && params.nullOn?.includes(code)) {
                return null;
            }

            if (code === 'too_many_requests' || response.status === 429) {
                const resumeAt = readRetryAfter(response, error);
                const wait = resumeAt - Date.now();
                if (retry < MAX_RATE_LIMIT_RETRIES && wait <= MAX_RATE_LIMIT_WAIT_MS) {
                    await waitFor(Math.max(wait, 0));
                    continue;
                }

                throw new FirefliesError(
                    `Fireflies rate limit exceeded (Free plan: 30 requests a minute, 500 a day; 10 deletions a minute); requests resume at ${new Date(resumeAt).toISOString()}`,
                    { operation: params.operation, status: response.status, code },
                );
            }

            if (code === 'auth_failed') {
                throw new FirefliesError(
                    'Fireflies rejected the API key; create a new one in Fireflies → Settings → Developer settings',
                    { operation: params.operation, status: response.status, code },
                );
            }

            throw new FirefliesError(
                `Fireflies ${params.operation} failed: ${error.message ?? code ?? `status ${response.status}`}`,
                { operation: params.operation, status: response.status, code },
            );
        }
    };
}

/** A GraphQL response body as Fireflies sends it, successful or not. */
interface GraphqlBody {
    data?: Record<string, unknown> | null;
    errors?: GraphqlError[];
}

/** One entry of a GraphQL `errors` array, with Fireflies' extensions. */
interface GraphqlError {
    message?: string;
    code?: string;
    extensions?: {
        code?: string;
        metadata?: { retryAfter?: number };
    };
}

async function send(endpoint: string, apiKey: string, params: FirefliesRequestParams) {
    try {
        return await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ query: params.query, variables: params.variables ?? {} }),
        });
    } catch (error) {
        throw new FirefliesError(`Could not reach Fireflies (${describeFailure(error)})`, {
            operation: params.operation,
            status: 0,
            code: null,
        });
    }
}

/** Fireflies answers errors with a JSON body under any status (500 for a bad key); null when it is not JSON. */
async function readBody(response: Response): Promise<GraphqlBody | null> {
    try {
        // The body is the vendor's JSON; GraphqlBody describes its documented envelope.
        return (await response.json()) as GraphqlBody;
    } catch {
        return null;
    }
}

/** When requests may resume, in epoch milliseconds: the error's `retryAfter`, else `Retry-After` seconds. */
function readRetryAfter(response: Response, error: GraphqlError): number {
    const retryAfter = error.extensions?.metadata?.retryAfter;
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter)) {
        return retryAfter;
    }

    const seconds = Number(response.headers.get('Retry-After'));
    if (response.headers.has('Retry-After') && Number.isFinite(seconds)) {
        return Date.now() + seconds * 1000;
    }

    return Date.now() + DEFAULT_RATE_LIMIT_WAIT_MS;
}

/** Names only the code or name of a failure, never its message. */
function describeFailure(error: unknown): string {
    if (!(error instanceof Error)) {
        return 'unknown error';
    }

    return 'code' in error && typeof error.code === 'string' ? error.code : error.name;
}
