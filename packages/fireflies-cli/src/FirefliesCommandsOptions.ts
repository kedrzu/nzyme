import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { FirefliesClient } from './defineFirefliesClient.js';

/** Options of {@link defineFirefliesCommands}. */
export interface FirefliesCommandsOptions {
    /** The command path prefix, space-separated. Default `fireflies`. */
    prefix?: string;
    /**
     * The personal API key, usually the consumer's `defineSecret`. Resolved only when a request is
     * about to be sent, so `--help` works without it, and a secret that is not set fails with its own
     * message naming how to store it.
     */
    apiKey: Injectable<string>;
    /** The GraphQL endpoint; for tests and proxies. Default `https://api.fireflies.ai/graphql`. */
    endpoint?: string;
}

/** What every Fireflies command is defined with: the options with their defaults applied. */
export interface FirefliesCommandParams {
    /** The command path prefix, space-separated. */
    prefix: string;
    /** The set's client from `defineFirefliesClient`, with the API key and endpoint. */
    client: Injectable<FirefliesClient>;
}
