import type { GoogleAuthOptions } from '@nzyme/google-auth/GoogleAuthOptions.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { QuoteAttributionOptions } from './compose.js';
import type { GmailClientShape } from './defineGmailClient.js';
import type { GmailLabelRules } from './labelRules.js';

/** Options of {@link defineGmailCommands}. */
export interface GmailCommandsOptions {
    /** The command path prefix, space-separated; empty registers the commands at the root. Default `gmail`. */
    prefix?: string;
    /**
     * The secrets provider, the declared token secret, the OAuth client provider, and the accounts the
     * project may use.
     */
    auth: GoogleAuthOptions;
    /** The project's label rules and named search views. */
    labels?: GmailLabelRules;
    /** How the attribution line of a reply quote is written. */
    reply?: QuoteAttributionOptions;
    /**
     * Registers the `filters list`, `filters create` and `filters delete` commands, and makes sign-in
     * also request the `gmail.settings.basic` scope they need. Off by default: the project keeps exactly
     * the `gmail.modify` scope, and its accounts need no new sign-in.
     */
    filters?: boolean;
    /**
     * Lets `filters create` make a filter that moves mail to the Trash (`--add TRASH`); needs `filters`.
     * Off by default: a filter only adds and removes labels. The Trash keeps mail 30 days, so nothing is
     * deleted for good; still, a filter bins every future match without anyone looking, so a project that
     * turns this on should have its agent create such a filter only with the person's explicit consent.
     * SPAM and forwarding stay refused.
     */
    allowTrashFilters?: boolean;
}

/** What every Gmail command is defined with: the Google sign-in params plus the Gmail options. */
export interface GmailCommandParams extends GoogleCommandParams {
    /** The set's client from `defineGmailClient`, authorising the account a command acts as. */
    client: Injectable<GmailClientShape>;
    /** The project's label rules and named search views. */
    labels?: GmailLabelRules;
    /** How the attribution line of a reply quote is written. */
    reply?: QuoteAttributionOptions;
}
