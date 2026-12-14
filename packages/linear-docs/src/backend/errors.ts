/** Linear answered with an HTTP error or GraphQL errors. */
export class LinearApiError extends Error {
    constructor(
        readonly status: number,
        readonly messages: string[],
    ) {
        super(`Linear answered ${status}: ${messages.join('; ') || 'no details'}`);
        this.name = 'LinearApiError';
    }
}

/** Linear could not be reached: no network, DNS, or a request that ran out of time. */
export class LinearNetworkError extends Error {
    constructor(cause: unknown) {
        super(`Linear cannot be reached: ${cause instanceof Error ? cause.message : 'unknown error'}`, { cause });
        this.name = 'LinearNetworkError';
    }
}

/** Linear kept refusing requests for their rate, past the run's time budget. */
export class LinearRateLimitError extends Error {
    constructor() {
        super('Linear is rate-limiting the requests; the rest waits for the next run');
        this.name = 'LinearRateLimitError';
    }
}
