import { randomBytes } from 'node:crypto';

import type { Credentials, OAuth2Client } from 'google-auth-library';
import { CodeChallengeMethod } from 'google-auth-library';

import { listenForOAuthCallback } from '@nzyme/node-utils/listenForOAuthCallback.js';
import { withTimeout } from '@nzyme/utils/withTimeout.js';

import type { GoogleClientCredentials } from './GoogleClientProvider.js';
import { GoogleSignInOutcomeUnknownError } from './GoogleSignInOutcomeUnknownError.js';
import { createOAuthClient } from './utils/createOAuthClient.js';
import { errorMessage } from './utils/errorMessage.js';

const EXCHANGE_TIMEOUT_MS = 30 * 1000;

/** Params of {@link requestGoogleTokens}. */
export interface RequestGoogleTokensParams {
    /** The OAuth client to sign in with. It must be a Desktop-app client. */
    credentials: GoogleClientCredentials;
    /** The token endpoint to use instead of Google's (tests). */
    tokenUrl: string | undefined;
    scopes: readonly string[];
    /** The account to preselect on Google's account chooser. */
    loginHint?: string;
    /** How long to wait for the person at the browser. */
    timeoutMs: number;
    /** Opens the sign-in URL; unset, it is only printed. */
    openUrl: ((url: string) => void) | undefined;
    /** Shows a line to the person signing in (the sign-in URL among them). */
    print(line: string): void;
    /**
     * Ends the wait at the browser when aborted. Aborted later, while the code is being exchanged, the
     * tokens are still returned, so the caller can revoke them. When Google's answer to the code is lost, there
     * is nothing to revoke with ({@link GoogleSignInOutcomeUnknownError}).
     */
    signal?: AbortSignal;
}

/** What Google issued for one sign-in. */
export interface GoogleTokensResponse {
    /** Authorised with {@link GoogleTokensResponse.tokens}. */
    client: OAuth2Client;
    tokens: Credentials;
    /** May lack some of the scopes asked for (`assertGoogleScopes`). */
    grantedScopes: string[];
}

/**
 * Has the person sign in with the installed-app OAuth flow: a loopback redirect on 127.0.0.1 and PKCE.
 * A Desktop-app client accepts any `http://127.0.0.1:<port>` redirect, so nothing stays running.
 * Stores nothing. Errors never carry a credential.
 */
export async function requestGoogleTokens(params: RequestGoogleTokensParams): Promise<GoogleTokensResponse> {
    const client = createOAuthClient(params.credentials, params.tokenUrl);
    const state = randomBytes(16).toString('hex');
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    // A Desktop-app client accepts any loopback port, so the server takes a free one.
    const callback = listenForOAuthCallback({
        redirectUri: 'http://127.0.0.1:0/',
        state,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
    });
    const { redirectUri } = callback;

    const url = client.generateAuthUrl({
        // Google returns a refresh token to a desktop app either way. A caller that keeps nothing ignores it and
        // revokes the access when its run ends.
        access_type: 'offline',
        // Always asks, so a repeated sign-in returns a refresh token too.
        prompt: 'consent',
        scope: [...params.scopes],
        state,
        login_hint: params.loginHint,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
    });

    params.print(`Sign in with Google in the browser. If it did not open, visit:\n${url}`);
    params.openUrl?.(url);

    const result = await callback.result;
    switch (result.kind) {
        case 'timeout':
            throw new Error(`Timed out after ${params.timeoutMs / 60_000} minutes waiting for the Google sign-in.`);
        case 'denied':
            throw new Error(`Google sign-in failed: ${result.error}`);
        case 'code':
            break;
    }

    const { tokens } = await withTimeout({
        operation: client.getToken({ code: result.code, codeVerifier, redirect_uri: redirectUri }),
        timeoutMs: EXCHANGE_TIMEOUT_MS,
    }).catch((error: unknown) => {
        if (isRefusal(error)) {
            throw new Error(`Google refused the sign-in code: ${errorMessage(error)}`);
        }

        throw new GoogleSignInOutcomeUnknownError(errorMessage(error));
    });
    client.setCredentials(tokens);

    return { client, tokens, grantedScopes: (tokens.scope ?? '').split(' ') };
}

/** Whether Google answered the code exchange with a refusal (4xx), as opposed to no answer or a server error. */
function isRefusal(error: unknown): boolean {
    if (typeof error !== 'object' || error === null || !('response' in error)) {
        return false;
    }

    const { response } = error;
    if (typeof response !== 'object' || response === null || !('status' in response)) {
        return false;
    }

    return typeof response.status === 'number' && response.status >= 400 && response.status < 500;
}
