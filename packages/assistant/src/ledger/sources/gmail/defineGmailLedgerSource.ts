import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import type { GoogleAuthShape } from '@nzyme/google-auth/defineGoogleAuth.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';

import { LedgerBinaryName } from '../../LedgerBinaryName.js';
import { LedgerDatabase } from '../../LedgerDatabase.js';
import type { LedgerSource } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { CreateGmailSyncApiCommand } from './CreateGmailSyncApiCommand.js';
import { syncGmail } from './syncGmail.js';

/** Options of {@link defineGmailLedgerSource}. */
export interface GmailLedgerSourceOptions {
    /** The source's name; `gmail` by default. Two mailboxes need two names, each keeps its own `historyId`. */
    name?: string;
    /** The person's Google sign-in, the one their `gmail` commands use. */
    auth: Injectable<GoogleAuthShape>;
    /** Which signed-in account, as `gmail --account` takes it; unset picks the only usable one. */
    account?: string;
    /** A label whose mail the first sync takes in as `handled` (processed and told); unset, all mail comes in new. */
    handledLabel?: string;
    /** An item's link from its thread id; Gmail's web link of the first signed-in account by default. */
    link?: (threadId: string) => string;
}

/**
 * A Gmail mailbox as a ledger source: every message that reached the person, one item per message, its thread the
 * place, counted whole in `status`. Read-only, through {@link CreateGmailSyncApiCommand}.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailLedgerSource(options: GmailLedgerSourceOptions): LedgerSource {
    const name = options.name ?? 'gmail';
    return defineLedgerSource({
        name,
        countedWhole: true,
        deps: {
            db: LedgerDatabase,
            auth: options.auth,
            binaryName: LedgerBinaryName,
            createApi: CreateGmailSyncApiCommand,
        },
        setup: ({ db, auth, binaryName, createApi }) => ({
            async sync(now) {
                const api = await createApi({
                    auth,
                    params: { prefix: 'gmail', service: gmailService, auth: options.auth },
                    binaryName,
                    account: options.account,
                });
                const result = await syncGmail(api, db, {
                    source: name,
                    now,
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
        }),
    });
}
