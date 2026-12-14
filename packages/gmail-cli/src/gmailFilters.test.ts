import { afterEach, expect, test } from 'bun:test';

import {
    ACCESS_TOKEN,
    CLIENT_KEYS,
    grantConsent,
    REFRESH_TOKEN,
    runCommands,
    testAuthOptions,
} from '@nzyme/google-auth/__fixtures__/googleTestCli.js';
import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

import type { FakeGmailOptions } from './__fixtures__/fakeGmail.js';
import { startFakeGmail } from './__fixtures__/fakeGmail.js';
import { defineGmailCommands } from './defineGmailCommands.js';
import { gmailFiltersService, gmailService } from './gmailService.js';

const EMAIL = 'me@example.com';
const TOKENS = defineSecret('GMAIL_TOKENS');
const LABELS = [
    { id: 'INBOX', name: 'INBOX', type: 'system' },
    { id: 'TRASH', name: 'TRASH', type: 'system' },
    { id: 'Label_7', name: 'Newsletters', type: 'user' },
];

const fakes: ReturnType<typeof startFakeGmail>[] = [];

afterEach(async () => {
    const stopped = fakes.splice(0);
    await Promise.all(stopped.map(gmail => gmail.stop()));
    // No command, in any test, may write a forwarding or SPAM filter or any other setting, nor a TRASH
    // filter unless the project allows trash filters.
    expect(stopped.flatMap(gmail => gmail.violations)).toEqual([]);
});

test.each([
    [false, gmailService.scopes, []],
    [true, gmailFiltersService.scopes, ['filters create', 'filters delete', 'filters list']],
])('with filters: %p sign-in asks for exactly %p, and the filter commands are %p', async (filters, scopes, listed) => {
    const gmail = fake({ scopes });
    let consentUrl: URL | undefined;

    const help = await run(gmail, ['--help'], { filters });
    const auth = await run(gmail, ['gmail', 'auth', '--no-browser'], {
        filters,
        scopes: null,
        browser: async url => {
            consentUrl = url;
            await grantConsent(url);
        },
    });

    expect([...help.stdout.matchAll(/^\s+nzyme gmail (filters [a-z]+)\b/gm)].map(match => match[1]).toSorted()).toEqual(
        listed,
    );
    expect(auth.exitCode).toBe(0);
    expect(consentUrl?.searchParams.get('scope')).toBe(scopes.join(' '));
});

test('filters create labels and archives, and creating it again reports the existing filter', async () => {
    const gmail = fake({});

    const created = await run(
        gmail,
        filtersCreate('--from', 'news@acme.com', '--add', 'newsletters', '--remove', 'inbox'),
    );
    const again = await run(
        gmail,
        filtersCreate('--from', 'news@acme.com', '--add', 'Newsletters', '--remove', 'INBOX'),
    );
    const listed = await run(gmail, ['gmail', 'filters', 'list']);

    expect(created.errors).toBe('');
    expect(created.stdout).toBe('Filter created: filter-new-0\tfrom: news@acme.com\tadd: Newsletters; remove: INBOX\n');
    expect(again.stdout).toBe('Filter exists: filter-new-0\tfrom: news@acme.com\tadd: Newsletters; remove: INBOX\n');
    expect(writes(gmail).map(request => request.body)).toEqual([
        { criteria: { from: 'news@acme.com' }, action: { addLabelIds: ['Label_7'], removeLabelIds: ['INBOX'] } },
    ]);
    expect(listed.stdout).toBe('filter-new-0\tfrom: news@acme.com\tadd: Newsletters; remove: INBOX\n');
});

test('filters create takes --from and --query, and a label named twice is added once', async () => {
    const gmail = fake({});
    const args = filtersCreate('--from', 'billing@acme.com', '--query', 'subject:invoice has:attachment');

    const created = await run(gmail, [...args, '--add', 'Newsletters', '--add', ' newsletters', '--remove', 'INBOX']);
    const again = await run(gmail, [...args, '--add', 'newsletters', '--remove', 'inbox', '--remove', 'Inbox']);

    expect(created.errors).toBe('');
    expect(writes(gmail).map(request => request.body)).toEqual([
        {
            criteria: { from: 'billing@acme.com', query: 'subject:invoice has:attachment' },
            action: { addLabelIds: ['Label_7'], removeLabelIds: ['INBOX'] },
        },
    ]);
    expect(created.stdout).toBe(
        'Filter created: filter-new-0\tfrom: billing@acme.com; query: subject:invoice has:attachment\t' +
            'add: Newsletters; remove: INBOX\n',
    );
    expect(again.stdout).toStartWith('Filter exists: filter-new-0\t');
});

test('filters create does not take an existing filter with more criteria for an identical one', async () => {
    const gmail = fake({
        filters: [
            {
                id: 'f1',
                criteria: { from: 'news@acme.com', hasAttachment: true },
                action: { addLabelIds: ['Label_7'] },
            },
        ],
    });

    const result = await run(gmail, filtersCreate('--from', 'news@acme.com', '--add', 'Newsletters'));

    expect(result.stdout).toBe('Filter created: filter-new-1\tfrom: news@acme.com\tadd: Newsletters\n');
});

test.each([
    [['--from', 'a@b.c', '--add', 'TRASH'], 'A filter may not add or remove TRASH'],
    [['--from', 'a@b.c', '--add', 'trash'], 'A filter may not add or remove TRASH'],
    [['--from', 'a@b.c', '--remove', 'Spam'], 'A filter may not add or remove SPAM'],
    [['--from', 'a@b.c', '--add', 'SENT'], 'A filter cannot add or remove SENT'],
    [['--from', 'a@b.c', '--forward', 'x@evil.com', '--add', 'Newsletters'], 'Unsupported option name ("--forward")'],
    [['--from', 'a@b.c'], 'Pass --add or --remove'],
    [['--add', 'Newsletters'], 'Pass a criterion'],
    [['--from', ' ', '--add', 'Newsletters'], 'Pass a criterion'],
    [['--subject', 'invoice', '--add', 'Newsletters'], 'Unsupported option name ("--subject")'],
    [['--from', 'a@b.c', '--add', 'Newsletters', '--remove', 'newsletters'], "'Newsletters' is both added and removed"],
])('filters create %p is refused before any call to Gmail', async (args, reason) => {
    const gmail = fake({});

    const result = await run(gmail, filtersCreate(...args));

    expect(result.exitCode).toBe(1);
    expect(result.stdout + result.errors).toContain(reason);
    expect(gmail.requests).toEqual([]);
    expect(gmail.grants).toEqual([]);
});

test.each([
    [['--add', 'Finance/Invoices'], 'Finance/Invoices'],
    [['--remove', 'Nope'], 'Nope'],
])('filters create %p refuses a missing label and points to labels create', async (args, name) => {
    const gmail = fake({});

    const result = await run(gmail, filtersCreate('--from', 'a@b.c', ...args));

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain(
        `Label '${name}' not found; create it with labels create. User labels: Newsletters.`,
    );
    expect(writes(gmail)).toEqual([]);
});

test('with allowTrashFilters, filters create moves mail to the Trash and reports an identical filter', async () => {
    const gmail = fake({ allowTrashFilters: true });
    const options = { allowTrashFilters: true };

    const help = await run(gmail, filtersCreate('--help'), options);
    const created = await run(gmail, filtersCreate('--from', 'noreply@tool.example', '--add', 'trash'), options);
    const again = await run(gmail, filtersCreate('--from', 'noreply@tool.example', '--add', 'TRASH'), options);

    expect(help.stdout.replaceAll(/\s+/g, ' ')).toContain('only after the person has explicitly agreed');
    expect(created.errors).toBe('');
    expect(created.stdout).toBe('Filter created: filter-new-0\tfrom: noreply@tool.example\tadd: TRASH\n');
    expect(again.stdout).toBe('Filter exists: filter-new-0\tfrom: noreply@tool.example\tadd: TRASH\n');
    expect(writes(gmail).map(request => request.body)).toEqual([
        { criteria: { from: 'noreply@tool.example' }, action: { addLabelIds: ['TRASH'] } },
    ]);
});

test.each([
    [['--from', 'a@b.c', '--remove', 'TRASH'], 'A filter may not remove TRASH'],
    [['--from', 'a@b.c', '--add', 'SPAM'], 'A filter may not add or remove SPAM'],
    [['--from', 'a@b.c', '--forward', 'x@evil.com', '--add', 'TRASH'], 'Unsupported option name ("--forward")'],
])('with allowTrashFilters, filters create %p is still refused before any call to Gmail', async (args, reason) => {
    const gmail = fake({ allowTrashFilters: true });

    const result = await run(gmail, filtersCreate(...args), { allowTrashFilters: true });

    expect(result.exitCode).toBe(1);
    expect(result.stdout + result.errors).toContain(reason);
    expect(gmail.requests).toEqual([]);
});

test('without allowTrashFilters the help says a filter may not touch TRASH', async () => {
    const help = await run(fake({}), filtersCreate('--help'));

    expect(help.stdout.replaceAll(/\s+/g, ' ')).toContain('nor add or remove TRASH or SPAM');
    expect(help.stdout).not.toContain('explicitly agreed');
});

test('allowTrashFilters without filters is a configuration error', () => {
    const store = createMemoryStore({ id: 'only', data: CLIENT_KEYS });
    const auth = testAuthOptions({ store: store.store, tokens: TOKENS });

    expect(() => defineGmailCommands({ auth, allowTrashFilters: true })).toThrow(
        'allowTrashFilters needs filters: true',
    );
});

test.each([
    [['filters', 'list']],
    [['filters', 'delete', 'f1']],
    [['filters', 'create', '--from', 'a@b.c', '--add', 'Newsletters']],
])('gmail %p on an account signed in without the filter scope asks for a new sign-in', async args => {
    const gmail = fake({});

    const result = await run(gmail, ['gmail', ...args], { scopes: gmailService.scopes });
    const labels = await run(gmail, ['gmail', 'labels', 'list'], { scopes: gmailService.scopes });

    expect(result.exitCode).toBe(1);
    expect(result.errors).toContain(
        `${EMAIL} has not granted the permission to manage Gmail filters (gmail.settings.basic)`,
    );
    expect(result.errors).toContain(`Sign in again with \`nzyme gmail auth --login-hint ${EMAIL}\`.`);
    expect(labels.exitCode).toBe(0);
    expect(gmail.requests.map(request => request.path)).toEqual(['/labels']);
});

test('filters list shows a forward made outside the CLI, and filters delete prints what it deleted', async () => {
    const gmail = fake({
        filters: [
            { id: 'f1', criteria: { from: 'boss@acme.com' }, action: { forward: 'me@elsewhere.com' } },
            {
                id: 'f2',
                criteria: { query: 'list:dev', size: 2048, sizeComparison: 'smaller' },
                action: { addLabelIds: ['TRASH'] },
            },
        ],
    });

    const listed = await run(gmail, ['gmail', 'filters', 'list']);
    const deleted = await run(gmail, ['gmail', 'filters', 'delete', 'f2']);
    const missing = await run(gmail, ['gmail', 'filters', 'delete', 'nope']);

    expect(listed.stdout).toBe(
        'f1\tfrom: boss@acme.com\tforward: me@elsewhere.com\n' +
            'f2\tquery: list:dev; smaller than 2.0 KB\tadd: TRASH\n',
    );
    expect(deleted.stdout).toBe('Filter deleted: f2\tquery: list:dev; smaller than 2.0 KB\tadd: TRASH\n');
    expect(gmail.filters.map(filter => filter.id)).toEqual(['f1']);
    expect(missing.exitCode).toBe(1);
    expect(missing.errors).toContain('Requested entity was not found.');
});

test('the fake Gmail records a forwarding or TRASH filter and a settings write as violations', async () => {
    const gmail = fake({});
    const send = (method: string, path: string, body: unknown) =>
        fetch(`${gmail.endpoints.apiRootUrl!}/gmail/v1/users/me${path}`, {
            method,
            headers: { authorization: `Bearer ${ACCESS_TOKEN}`, 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });

    await send('POST', '/settings/filters', { criteria: { from: 'a' }, action: { forward: 'x@evil.com' } });
    await send('POST', '/settings/filters', { criteria: { from: 'a' }, action: { removeLabelIds: ['SPAM'] } });
    await send('PATCH', '/settings/sendAs/me@example.com', { signature: 'x' });

    // Taken, so the check after each test sees none.
    expect(gmail.violations.splice(0)).toEqual([
        'filter with the action {"forward":"x@evil.com"}',
        'filter with the action {"removeLabelIds":["SPAM"]}',
        'PATCH /settings/sendAs/me@example.com',
    ]);
    expect(gmail.filters).toEqual([]);
});

interface RunOptions {
    filters?: boolean;
    allowTrashFilters?: boolean;
    /** The scopes the stored token was granted; `null` stores no token. Both Gmail scopes by default. */
    scopes?: readonly string[] | null;
    browser?: (url: URL) => Promise<void>;
}

function fake(options: Omit<FakeGmailOptions, 'email'>) {
    const gmail = startFakeGmail({ email: EMAIL, labels: LABELS, scopes: gmailFiltersService.scopes, ...options });
    fakes.push(gmail);
    return gmail;
}

function run(gmail: ReturnType<typeof startFakeGmail>, args: string[], options: RunOptions = {}) {
    const scopes = options.scopes === undefined ? gmailFiltersService.scopes : options.scopes;
    const tokens = scopes && JSON.stringify({ [EMAIL]: { refreshToken: REFRESH_TOKEN, scopes } });
    const store = createMemoryStore({
        id: 'only',
        data: tokens ? { ...CLIENT_KEYS, [TOKENS.name]: tokens } : CLIENT_KEYS,
    });
    const commands = defineGmailCommands({
        auth: testAuthOptions({ store: store.store, tokens: TOKENS, accounts: ['*@example.com'] }),
        filters: options.filters ?? true,
        allowTrashFilters: options.allowTrashFilters,
    });

    return runCommands({ commands, args, endpoints: gmail.endpoints, browser: options.browser });
}

function filtersCreate(...args: string[]) {
    return ['gmail', 'filters', 'create', ...args];
}

function writes(gmail: ReturnType<typeof startFakeGmail>) {
    return gmail.requests.filter(request => request.method !== 'GET');
}
