import type { gmail_v1 } from '@googleapis/gmail';
import { gmail } from '@googleapis/gmail';

import { CliBinaryName } from '@nzyme/cli-core/CliBinaryName.js';
import { CommandScope } from '@nzyme/cli-core/Command.js';
import { authorizeGoogleAccount } from '@nzyme/google-auth/authorizeGoogleAccount.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { defineService } from '@nzyme/ioc/Service.js';

/**
 * The second argument of every Gmail API call. The API root is honoured only here: the client's
 * global `rootUrl` is ignored, by media uploads among others.
 */
export interface GmailCallOptions {
    /** The fake's root in tests, unset (Google's) otherwise. */
    rootUrl: string | undefined;
}

/** The Gmail API authorised as one account. */
export interface GmailClient {
    email: string;
    gmail: gmail_v1.Gmail;
    /** Pass to every call: `gmail.users.labels.list({ userId: 'me' }, call)`. */
    call: GmailCallOptions;
    /** The scopes the account granted at sign-in. */
    scopes: string[];
    /** The command signing the account in, for an error that asks for a new sign-in. */
    signInCommand: string;
}

/** Authorises the account a command acts on. */
export interface GmailClientShape {
    /**
     * The Gmail API as the account (`--account`), or as the only usable one when unset. Throws, naming the sign-in
     * command, when no account can be used.
     */
    authorize(account: string | undefined): Promise<GmailClient>;
}

/**
 * Defines the Gmail client of a command set: it authorises an account with the set's Google sign-in, and its errors
 * name the set's sign-in command as the person types it. Per command, as the sign-in is. Define it once per command
 * set; a product reading Gmail outside the commands defines its own with the same params.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailClient(params: GoogleCommandParams) {
    return defineService({
        name: 'GmailClient',
        scope: CommandScope,
        deps: { auth: params.auth, binaryName: CliBinaryName },
        setup({ auth, binaryName }): GmailClientShape {
            return { authorize };

            async function authorize(account: string | undefined): Promise<GmailClient> {
                const signInCommand = commandLine(binaryName, params.prefix, 'auth');
                const authorized = await authorizeGoogleAccount({
                    auth,
                    service: params.service,
                    account,
                    signInCommand,
                });

                return {
                    email: authorized.email,
                    gmail: gmail({ version: 'v1', auth: authorized.client }),
                    call: { rootUrl: auth.endpoints.apiRootUrl },
                    scopes: authorized.scopes,
                    signInCommand,
                };
            }
        },
    });
}
