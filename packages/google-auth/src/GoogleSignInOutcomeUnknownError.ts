/**
 * Thrown by `requestGoogleTokens` when the person approved the sign-in but Google's answer to the code did not
 * arrive (a timeout, a lost connection, a server error). Google may have granted the access all the same, and
 * nothing holds a token to revoke it with, so the caller tells the person where to remove it.
 */
export class GoogleSignInOutcomeUnknownError extends Error {
    constructor(reason: string) {
        super(`Google's answer to the sign-in code did not arrive (${reason}). The access may have been granted.`);
        this.name = 'GoogleSignInOutcomeUnknownError';
    }
}
