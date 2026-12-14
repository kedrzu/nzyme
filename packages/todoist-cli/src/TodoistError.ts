/** What a {@link TodoistError} is built from. */
export interface TodoistErrorOptions {
    /** The HTTP method sent. */
    method: string;
    /** The request path, `/api/v1/…`, without the query. */
    path: string;
    /** The HTTP status; `0` when no response arrived (a refused connection, a timeout). */
    status: number;
    /** The API's `error` text, or why no response arrived; already free of the token. */
    detail?: string;
}

/**
 * A failed Todoist request. The first line of the message is `Todoist <METHOD> <path> failed: <status>`,
 * the API's error text follows on the next line. Built only from values the client has already
 * scrubbed of the token, and never given a `cause`: a CLI logs the whole error object.
 */
export class TodoistError extends Error {
    /** The HTTP method sent. */
    public readonly method: string;
    /** The request path, without the query. */
    public readonly path: string;
    /** The HTTP status; `0` when no response arrived. */
    public readonly status: number;

    /** Builds the message from the method, path, status and detail. */
    public constructor(options: TodoistErrorOptions) {
        const status = options.status === 0 ? 'no response' : String(options.status);
        const detail = options.detail ? `\n${options.detail}` : '';
        super(`Todoist ${options.method} ${options.path} failed: ${status}${detail}`);
        this.name = 'TodoistError';
        this.method = options.method;
        this.path = options.path;
        this.status = options.status;
    }
}
