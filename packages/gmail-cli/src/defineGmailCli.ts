import { readFileSync } from 'node:fs';

import type { CommandClass } from '@nzyme/cli-core/Command.js';
import type { GoogleClientProvider } from '@nzyme/google-auth/GoogleClientProvider.js';
import { defineService } from '@nzyme/ioc/Service.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';
import type { Keychain } from '@nzyme/secrets/osKeychain.js';
import type { SecretStore } from '@nzyme/secrets/SecretStore.js';
import { keychainStore } from '@nzyme/secrets/keychainStore.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { defineGmailCommands } from './defineGmailCommands.js';
import type { LoadedGmailCliConfig } from './gmailCliConfig.js';

/** Options of {@link defineGmailCli}. */
export interface GmailCliOptions {
    /** The loaded config, or the error every command that needs it throws. */
    config: LoadedGmailCliConfig;
    /** Where the tokens are kept; the OS keychain by default. */
    keychain?: Keychain;
}

/** The secret holding the signed-in accounts, kept in the keychain scope of the configured client. */
const GMAIL_TOKENS = defineSecret('GMAIL_TOKENS');

/**
 * The commands of the standalone `gmail` binary, at the root. The tokens live only in the keychain
 * scope `gmail-cli/<clientId>`, so a config with another client id sees none of them. Without a valid
 * config the commands are still defined, so `--help` works; the ones that need the store or the client
 * throw the config's `UsageError` when they run.
 */
export function defineGmailCli(options: GmailCliOptions): CommandClass[] {
    const { config: loaded, keychain } = options;
    const config = 'config' in loaded ? loaded.config : undefined;

    const store = defineService<SecretStore>({
        name: 'GmailCliStore',
        setup: () => keychainStore({ scope: `gmail-cli/${requireConfig().clientId}`, keychain }),
    });
    const client = defineService<GoogleClientProvider>({
        name: 'GmailCliClient',
        setup: () => {
            const { clientId, clientSecret } = requireConfig();
            return { getClient: () => Promise.resolve({ clientId, clientSecret }) };
        },
    });

    return defineGmailCommands({
        prefix: '',
        auth: { store, tokens: GMAIL_TOKENS, client, accounts: config?.accounts },
        labels: config?.labels,
        reply: config?.reply,
        filters: config?.filters,
    });

    function requireConfig() {
        if ('error' in loaded) {
            throw loaded.error;
        }

        return loaded.config;
    }
}

/** The version of this package, read from its `package.json` (one level above `src/` and `dist/`). */
export function readGmailCliVersion(): string {
    const manifest: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    if (!isPlainObject(manifest) || typeof manifest.version !== 'string') {
        throw new Error('@nzyme/gmail-cli package.json has no version');
    }
    return manifest.version;
}
