import { withQuery } from 'ufo';

import type { Endpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { defineFetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';
import type { FetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { defineService } from '@nzyme/ioc/Service.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { TodoistError } from './TodoistError.js';

/** Options of {@link defineTodoistClient}. */
export interface TodoistClientOptions {
    /** The API token, sent as `Authorization: Bearer`; typically a `defineSecret('TODOIST_API_TOKEN')`. */
    apiToken: Injectable<string>;
    /** The API origin; `https://api.todoist.com` when omitted. Endpoint paths start with `/api/v1/`. */
    baseUrl?: string;
    /**
     * Sent with every request. Todoist records it as the `client` of every change in the activity log,
     * which is how an agent's changes are told apart from the owner's: both use the owner's token.
     */
    userAgent?: string;
}

/** The API origin used when no `baseUrl` is given. */
export const TODOIST_BASE_URL = 'https://api.todoist.com';
/** The User-Agent used when no `userAgent` is given. */
export const TODOIST_USER_AGENT = '@nzyme/todoist-cli (+https://github.com/kedrzu/nzyme)';
/** How long one request, body included, may take before it is abandoned. */
const TIMEOUT_MS = 30_000;
/** How much of a non-JSON error body is kept. */
const MAX_DETAIL_LENGTH = 500;

/**
 * Defines the `TodoistClient` service: a fetch client running Todoist endpoints. An endpoint's `request`
 * gives the path (`/api/v1/…`), method, query and JSON body; the client sends the token and the
 * User-Agent, refuses redirects (the token is never forwarded to another host) and gives up after 30 s.
 * The token is scrubbed from the response text before the endpoint's `response` reads it, so nothing
 * a command prints can carry it. A non-2xx status or a failed request throws a {@link TodoistError}.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistClient(options: TodoistClientOptions) {
    return defineService({
        name: 'TodoistClient',
        deps: { apiToken: options.apiToken },
        setup({ apiToken }): FetchClient {
            const baseUrl = options.baseUrl ?? TODOIST_BASE_URL;
            const userAgent = options.userAgent ?? TODOIST_USER_AGENT;
            if (apiToken === '') {
                throw new Error('The Todoist API token is empty');
            }

            return defineFetchClient(run);

            async function run(endpoint: Endpoint<unknown, unknown>, params?: unknown) {
                const { url: path, query, method = 'GET', headers, body } = endpoint.request(params);
                const url = new URL(withQuery(new URL(path, baseUrl).href, query ?? {}));

                let response: Response;
                let text: string;
                try {
                    response = await fetch(url, {
                        method,
                        body,
                        redirect: 'error',
                        signal: AbortSignal.timeout(TIMEOUT_MS),
                        headers: {
                            ...headers,
                            Authorization: `Bearer ${apiToken}`,
                            'User-Agent': userAgent,
                            Accept: 'application/json',
                        },
                    });
                    text = redact(await response.text());
                } catch (error) {
                    const detail =
                        error instanceof Error && error.name === 'TimeoutError'
                            ? `timed out after ${TIMEOUT_MS / 1000} s`
                            : redact(error instanceof Error ? error.message : 'unknown error');
                    throw new TodoistError({ method, path: url.pathname, status: 0, detail });
                }

                if (!response.ok) {
                    throw new TodoistError({
                        method,
                        path: url.pathname,
                        status: response.status,
                        detail: readDetail(text),
                    });
                }

                if (!endpoint.response) {
                    return undefined;
                }

                return endpoint.response(
                    new Response(text, { status: response.status, headers: response.headers }),
                    params,
                );
            }

            /**
             * Removes the token from text, verbatim and in the escaped forms a JSON body may hold it in,
             * so it is gone before the text is parsed and its strings unescaped.
             */
            function redact(text: string) {
                const escaped = JSON.stringify(apiToken).slice(1, -1);
                return text
                    .replaceAll(apiToken, '[redacted]')
                    .replaceAll(escaped, '[redacted]')
                    .replaceAll(escaped.replaceAll('/', '\\/'), '[redacted]');
            }
        },
    });
}

/** The API's `error` text from an error body, or the body itself, shortened, when it is not one. */
function readDetail(text: string): string {
    try {
        const body: unknown = JSON.parse(text);
        if (isPlainObject(body) && typeof body.error === 'string') {
            return body.error;
        }
    } catch {
        // Not JSON: an HTML error page or plain text, kept as it is below.
    }

    return text.trim().slice(0, MAX_DETAIL_LENGTH);
}
