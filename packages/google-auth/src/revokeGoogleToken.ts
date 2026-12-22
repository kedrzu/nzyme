import { withTimeout } from '@nzyme/utils/withTimeout.js';

const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const TIMEOUT_MS = 10 * 1000;

/** Params of {@link revokeGoogleToken}. */
export interface RevokeGoogleTokenParams {
    /** An access or a refresh token. */
    token: string;
    /** The revocation endpoint to use instead of Google's (tests). */
    revokeUrl: string | undefined;
}

/**
 * Ends the access the account gave: Google invalidates every token issued to any OAuth client of the
 * same Cloud project for that account, so another command signed in through that project stops working too.
 * Throws when Google does not confirm it, as for a token that has expired; the error never carries the token.
 */
export async function revokeGoogleToken({ token, revokeUrl = REVOKE_URL }: RevokeGoogleTokenParams): Promise<void> {
    const response = await withTimeout({
        operation: signal => fetch(revokeUrl, { method: 'POST', body: new URLSearchParams({ token }), signal }),
        timeoutMs: TIMEOUT_MS,
    });
    await response.body?.cancel();

    if (!response.ok) {
        throw new Error(`Google answered the revocation with ${response.status}.`);
    }
}
