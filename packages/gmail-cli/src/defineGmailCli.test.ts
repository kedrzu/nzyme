import { afterEach, expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';
import type { GoogleCommandResult } from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import {
    CLIENT,
    CLIENT_ID,
    CREDENTIALS,
    grantConsent,
    OTHER_CLIENT,
    REFRESH_TOKEN,
    runCommands,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { createMemoryKeychain } from '@nzyme/secrets/__fixtures__/createMemoryKeychain.js';

import { startFakeGmail } from './__fixtures__/fakeGmail.js';
import { defineGmailCli } from './defineGmailCli.js';
import type { GmailCliConfig } from './gmailCliConfig.js';

const EMAIL = 'me@example.com';
const TOKENS_ITEM = `keychain:gmail-cli/${CLIENT_ID}:GMAIL_TOKENS`;

const fakes: ReturnType<typeof startFakeGmail>[] = [];

afterEach(async () => {
    const stopped = fakes.splice(0);
    await Promise.all(stopped.map(gmail => gmail.stop()));
    // The binary adds only the Gmail commands: none may send or permanently delete.
    expect(stopped.flatMap(gmail => gmail.violations)).toEqual([]);
});

test('auth writes the tokens under the keychain scope of the client id, and a later command reads them', async () => {
    const gmail = fake();
    const keychain = createMemoryKeychain();

    const auth = await run(gmail, keychain, { ...CLIENT }, ['auth', '--no-browser', '--login-hint', EMAIL], true);
    const accounts = await run(gmail, keychain, { ...CLIENT }, ['accounts']);

    expect(auth.exitCode).toBe(0);
    expect([...keychain.values.keys()].toSorted()).toEqual([`keychain:gmail-cli/${CLIENT_ID}`, TOKENS_ITEM]);
    expect(keychain.values.get(TOKENS_ITEM)).toContain(REFRESH_TOKEN);
    expect(accounts.stdout).toContain(EMAIL);
    // The tokens are in the keychain only, never in any output.
    for (const result of [auth, accounts]) {
        expectNoCredential(result);
    }
});

test('a config with another client id sees no account of the first', async () => {
    const gmail = fake();
    const keychain = createMemoryKeychain();
    await run(gmail, keychain, { ...CLIENT }, ['auth', '--no-browser', '--login-hint', EMAIL], true);

    const other = await run(gmail, keychain, { ...OTHER_CLIENT }, ['accounts']);

    expect(other.exitCode).toBe(0);
    expect(other.stdout).not.toContain(EMAIL);
    expect([...keychain.values.keys()].every(key => !key.includes(OTHER_CLIENT.clientId))).toBe(true);
    expectNoCredential(other);
});

test('labels and accounts from the file take effect', async () => {
    const gmail = fake();
    const keychain = createMemoryKeychain();
    await run(gmail, keychain, { ...CLIENT }, ['auth', '--no-browser', '--login-hint', EMAIL], true);

    const views = await run(gmail, keychain, { ...CLIENT, labels: { views: { inbox: 'in:inbox' } } }, [
        'search',
        '--view',
        'inbox',
    ]);
    const noView = await run(gmail, keychain, { ...CLIENT }, ['search', '--view', 'inbox']);
    const allowed = await run(gmail, keychain, { ...CLIENT, accounts: ['someone@else.com'] }, ['accounts']);

    expect(views.exitCode).toBe(0);
    expect(gmail.requests.some(request => request.query.get('q') === 'in:inbox')).toBe(true);
    expect(noView.exitCode).toBe(1);
    expect(allowed.stdout).toContain('not allowed');
});

test.each([
    ['not found', new UsageError('No .gmail-cli.json found in /x')],
    ['malformed', new UsageError('Gmail CLI config /x/.gmail-cli.json: clientId must be a string.')],
])('with a config that is %s, --help works and a command throws the config error', async (_name, error) => {
    const keychain = createMemoryKeychain();
    const commands = defineGmailCli({ config: { error }, keychain });

    const help = await runCommands({ commands, args: ['--help'], endpoints: fake().endpoints });
    const search = await runCommands({ commands, args: ['search', 'x'], endpoints: fake().endpoints });

    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain('search');
    expect(search.exitCode).toBe(1);
    expect(search.errors).toContain(error.message);
    expect(keychain.values.size).toBe(0);
});

function fake() {
    const gmail = startFakeGmail({ email: EMAIL });
    fakes.push(gmail);
    return gmail;
}

function run(
    gmail: ReturnType<typeof startFakeGmail>,
    keychain: ReturnType<typeof createMemoryKeychain>,
    config: GmailCliConfig,
    args: string[],
    consent = false,
) {
    const commands = defineGmailCli({ config: { config, path: '/x/.gmail-cli.json' }, keychain });
    return runCommands({
        commands,
        args,
        endpoints: gmail.endpoints,
        browser: consent ? grantConsent : undefined,
    });
}

function expectNoCredential(result: GoogleCommandResult) {
    const output = [result.stdout, result.stderr, result.errors].join('\n');
    for (const credential of CREDENTIALS) {
        expect(output).not.toContain(credential);
    }
}
