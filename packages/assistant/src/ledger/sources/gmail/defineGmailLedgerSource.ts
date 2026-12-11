import { createGmailClient } from '@nzyme/gmail-cli/createGmailClient.js';
import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import type { GoogleAuthShape } from '@nzyme/google-auth/defineGoogleAuth.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { LedgerSource, LedgerSyncContext } from '../../LedgerSource.js';
import { createGmailSyncApi } from './createGmailSyncApi.js';
import type { GmailSyncApi } from './syncGmail.js';
import { syncGmail } from './syncGmail.js';

/** Options of {@link defineGmailLedgerSource}: what every Gmail source takes, and where it reads the mail from. */
export type GmailLedgerSourceOptions = GmailLedgerSourceCommonOptions &
    (GmailLedgerSourceAuthOptions | GmailLedgerSourceApiOptions);

/** What every Gmail source takes. */
export interface GmailLedgerSourceCommonOptions {
    /** The source's name; `gmail` by default. Two mailboxes need two names, each keeps its own `historyId`. */
    name?: string;
    /** A label whose mail the first sync takes in as `handled` (processed and told); unset, all mail comes in new. */
    handledLabel?: string;
    /** An item's link from its thread id; Gmail's web link of the first signed-in account by default. */
    link?: (threadId: string) => string;
}

/** The mailbox read as the person signed in, the way the `gmail` commands read it. */
export interface GmailLedgerSourceAuthOptions {
    /** The person's Google sign-in, the one their `gmail` commands use. */
    auth: Injectable<GoogleAuthShape>;
    /** Which signed-in account, as `gmail --account` takes it; unset picks the only usable one. */
    account?: string;
}

/** The mailbox read through a given API: a fake in tests and evals. */
export interface GmailLedgerSourceApiOptions {
    api: (context: LedgerSyncContext) => GmailSyncApi;
}

/**
 * A Gmail mailbox as a ledger source: every message that reached the person, one item per message, its thread the
 * place, counted whole in `status`. Read-only.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailLedgerSource(options: GmailLedgerSourceOptions): LedgerSource {
    const name = options.name ?? 'gmail';
    return {
        name,
        countedWhole: true,
        async sync(context) {
            const result = await syncGmail(await createApi(context), context.db, {
                source: name,
                now: context.now,
                handledLabel: options.handledLabel,
                link: options.link,
            });
            return {
                lines: [
                    `${result.added} new items of ${result.read} messages read` +
                        (result.full ? ' (the whole mailbox listed)' : ''),
                ],
            };
        },
    };

    async function createApi(context: LedgerSyncContext): Promise<GmailSyncApi> {
        if ('api' in options) {
            return options.api(context);
        }
        const client = await createGmailClient({
            auth: context.container.resolve(options.auth),
            params: { prefix: 'gmail', service: gmailService, auth: options.auth },
            binaryName: context.binaryName,
            account: options.account,
        });
        return createGmailSyncApi(client);
    }
}
