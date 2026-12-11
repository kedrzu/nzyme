import { gmail } from '@googleapis/gmail';

import type { GoogleService } from '@nzyme/google-auth/GoogleService.js';
import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';

/** Reads, labels, drafts and trashes mail; every Gmail command needs it. */
const GMAIL_MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

/**
 * Manages filters (and other basic settings), which `gmail.modify` does not cover. Requested only when
 * the project enables the filter commands.
 */
export const GMAIL_SETTINGS_SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic';

/** Gmail as a Google service: its scopes, and the account's address from its profile. */
export const gmailService: GoogleService = immutable<GoogleService>({
    name: 'GMAIL',
    scopes: [GMAIL_MODIFY_SCOPE],
    async resolveEmail(auth, rootUrl) {
        const profile = await gmail({ version: 'v1', auth }).users.getProfile({ userId: 'me' }, { rootUrl });
        const email = profile.data.emailAddress;
        assert(email, 'The Gmail profile has no email address');
        return email;
    },
});

/**
 * {@link gmailService} with the filter scope on top, for a project that enables the filter commands.
 * Accounts signed in before keep working for every other command; only the filter commands ask them to
 * sign in again.
 */
export const gmailFiltersService: GoogleService = immutable<GoogleService>({
    ...gmailService,
    scopes: [GMAIL_MODIFY_SCOPE, GMAIL_SETTINGS_SCOPE],
});
