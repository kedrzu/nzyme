import { afterEach, expect, test } from 'bun:test';

import { GoogleSignInOutcomeUnknownError } from './GoogleSignInOutcomeUnknownError.js';
import { requestGoogleTokens } from './requestGoogleTokens.js';

let stop: (() => Promise<void>) | undefined;

afterEach(async () => {
    await stop?.();
});

// Must protect: a lost answer may hide a granted access, so it must never read as Google's refusal.
test.each([
    ['a refusal', 400, Error, 'Google refused the sign-in code'],
    ['a server error', 500, GoogleSignInOutcomeUnknownError, 'may have been granted'],
])('%s from the token endpoint is reported as such', async (_, status, errorClass, message) => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () => Response.json({ error: 'invalid_grant' }, { status }),
    });
    stop = () => server.stop(true);

    const signIn = requestGoogleTokens({
        credentials: { clientId: 'client-id', clientSecret: 'client-secret' },
        tokenUrl: `http://127.0.0.1:${server.port}/token`,
        scopes: ['scope'],
        timeoutMs: 5000,
        openUrl: url => void approve(new URL(url)),
        print: () => {},
    });

    const error = await signIn.then(
        () => undefined,
        (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(errorClass);
    expect(String(error)).toContain(message);
    expect(error instanceof GoogleSignInOutcomeUnknownError).toBe(status === 500);
});

async function approve(url: URL) {
    const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
    redirect.searchParams.set('code', 'code');
    redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
    await (await fetch(redirect)).text();
}
