import { ApplicationError } from '@nzyme/logging/ApplicationError.js';

/** What {@link SlackFileDownloadError} carries for the log. */
export interface SlackFileDownloadErrorData {
    fileId: string;
    status?: number;
    contentType?: string;
    /** The network failure behind it, when the file host could not be reached or the transfer broke. */
    cause?: unknown;
}

/** Options of {@link SlackFileDownloadError}. */
export interface SlackFileDownloadErrorOptions {
    /** Signing in again fixes it: the token lacks the scope the download needs. */
    signInRequired: boolean;
}

/**
 * Slack would not hand over a file's content. `downloadSlackFiles` reports it as that file's failure and
 * goes on with the others; the message names the file and is printed as it is.
 */
export class SlackFileDownloadError extends ApplicationError<SlackFileDownloadErrorData> {
    /** Signing in again fixes it: the token lacks the scope the download needs. */
    readonly signInRequired: boolean;

    constructor(message: string, data: SlackFileDownloadErrorData, options: SlackFileDownloadErrorOptions) {
        super(message, data);
        this.name = 'SlackFileDownloadError';
        this.signInRequired = options.signInRequired;
    }
}
