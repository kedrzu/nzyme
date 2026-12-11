import type { CreateGmailClientParams } from '@nzyme/gmail-cli/createGmailClient.js';
import { createGmailClient } from '@nzyme/gmail-cli/createGmailClient.js';
import { defineCommand } from '@nzyme/ioc/Command.js';

import { createGmailSyncApi } from './createGmailSyncApi.js';
import type { GmailSyncApi } from './syncGmail.js';

/** Authorises the account and returns the read-only calls a Gmail sync makes. */
export type CreateGmailSyncApiCommandShape = (params: CreateGmailClientParams) => Promise<GmailSyncApi>;

/**
 * The Gmail API a Gmail ledger source reads through, authorised as the person. Tests and evals set it in the root
 * container to a fake mailbox.
 */
export const CreateGmailSyncApiCommand = defineCommand({
    name: 'CreateGmailSyncApiCommand',
    setup(): CreateGmailSyncApiCommandShape {
        return async params => createGmailSyncApi(await createGmailClient(params));
    },
});
