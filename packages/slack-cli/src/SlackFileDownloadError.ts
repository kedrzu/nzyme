import { ApplicationError } from '@nzyme/logging/ApplicationError.js';

/** What {@link SlackFileDownloadError} carries for the log. */
export interface SlackFileDownloadErrorData {
    fileId: string;
    status?: number;
    contentType?: string;
}

/** Options of {@link SlackFileDownloadError}. */
export interface SlackFileDownloadErrorOptions {
    /** Signing in again fixes it: the token lacks the scope the download needs. */
    signInRequired: boolean;
}

/**
 * Slack would not hand over a file's content. `resolveSlackFailure` prints the message as it is, adding
 * the sign-in command when {@link SlackFileDownloadError.signInRequired} says signing in again fixes it.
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
