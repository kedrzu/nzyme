import { ApplicationError } from '@nzyme/logging/ApplicationError.js';
import type { LogValue } from '@nzyme/logging/LogValue.js';

/** Data of a {@link FirefliesError}. Never the API key, the request or the response body. */
export interface FirefliesErrorData {
    /** The GraphQL field the request called, e.g. `transcripts`. */
    operation: string;
    /** The HTTP status; 0 when Fireflies could not be reached. */
    status: number;
    /** Fireflies' error code (`auth_failed`, `too_many_requests`, …); null when the response had none. */
    code: string | null;
    [key: string]: LogValue;
}

/** A failed Fireflies request. */
export class FirefliesError extends ApplicationError {
    declare public readonly data: FirefliesErrorData;

    /** Creates the error with a fixed message and the operation/status/code data. */
    constructor(message: string, data: FirefliesErrorData) {
        super(message, data);
        this.name = 'FirefliesError';
    }
}
