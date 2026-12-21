import { openInBrowser } from '@nzyme/node-utils/openInBrowser.js';

import type { GoogleClientCredentials } from './GoogleClientProvider.js';
import type { GoogleToken } from './googleTokens.js';
import type { GoogleService } from './GoogleService.js';
import { requestGoogleTokens } from './requestGoogleTokens.js';
import { assertGoogleScopes } from './utils/assertGoogleScopes.js';
import { errorMessage } from './utils/errorMessage.js';

const TIMEOUT_MS = 5 * 60 * 1000;

/** Options of {@link signInGoogle}. */
export interface SignInGoogleParams {
    /** The OAuth client to sign in with. It must be a Desktop-app client. */
    credentials: GoogleClientCredentials;
    /** The token endpoint to use instead of Google's (tests). */
    tokenUrl: string | undefined;
    service: GoogleService;
    /** Passed to `service.resolveEmail`. */
    apiRootUrl: string | undefined;
    /** The account to preselect on Google's account chooser. */
    loginHint?: string;
    /** Whether to try opening the sign-in URL in the default browser. */
    openBrowser: boolean;
    /** Shows a line to the person signing in (the sign-in URL among them). */
    print(line: string): void;
}

/**
 * Signs an account in ({@link requestGoogleTokens}) to be used later without the person.
 * Requires a refresh token and every scope of the service. Errors never carry a credential.
 */
export async function signInGoogle(params: SignInGoogleParams): Promise<GoogleToken> {
    const { service } = params;
    const { client, tokens, grantedScopes } = await requestGoogleTokens({
        credentials: params.credentials,
        tokenUrl: params.tokenUrl,
        scopes: service.scopes,
        accessType: 'offline',
        loginHint: params.loginHint,
        timeoutMs: TIMEOUT_MS,
        openUrl: params.openBrowser ? openInBrowser : undefined,
        print: line => params.print(line),
    });
    const refreshToken = tokens.refresh_token;
    if (!refreshToken) {
        throw new Error(
            "Google returned no refresh token. Remove the app's access at https://myaccount.google.com/permissions and sign in again.",
        );
    }

    assertGoogleScopes(service.scopes, grantedScopes);

    // Errors keep only their message here: an HTTP client's error carries the request, credentials included.
    const email = await service.resolveEmail(client, params.apiRootUrl).catch((error: unknown) => {
        throw new Error(`Signed in, but the account's address could not be read: ${errorMessage(error)}`);
    });

    return { email, refreshToken, scopes: grantedScopes };
}
