import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'bun:test';

import { UsageError } from '@nzyme/cli-core';

import { findGmailCliConfig, loadGmailCliConfig, readGmailCliConfig } from './gmailCliConfig.js';

const SECRET = 'sentinel-secret-9f3a';
const valid = { clientId: 'id.apps.googleusercontent.com', clientSecret: SECRET };

let tmp: string;
let nested: string;

async function write(name: string, content: unknown): Promise<string> {
    const file = path.join(tmp, name);
    await fs.writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
    return file;
}

async function readError(content: unknown): Promise<string> {
    const file = await write('case.json', content);
    const error = await readGmailCliConfig(file).catch((e: unknown) => e);
    if (!(error instanceof UsageError)) {
        throw new TypeError('expected a UsageError');
    }
    expect(error.message).toContain(file);
    expect(error.message).not.toContain(SECRET);
    return error.message;
}

beforeAll(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'gmail-cfg-')));
    nested = path.join(tmp, 'a', 'b');
    await fs.mkdir(nested, { recursive: true });
});

afterAll(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
});

test('find: the nearest .gmail-cli.json above cwd wins', async () => {
    await fs.writeFile(path.join(tmp, '.gmail-cli.json'), '{}');
    expect(await findGmailCliConfig({ cwd: nested, env: {} })).toEqual({ path: path.join(tmp, '.gmail-cli.json') });
    await fs.writeFile(path.join(tmp, 'a', '.gmail-cli.json'), '{}');
    expect(await findGmailCliConfig({ cwd: nested, env: {} })).toEqual({
        path: path.join(tmp, 'a', '.gmail-cli.json'),
    });
    await fs.rm(path.join(tmp, 'a', '.gmail-cli.json'));
    await fs.rm(path.join(tmp, '.gmail-cli.json'));
});

test('find: GMAIL_CLI_CONFIG replaces the search and resolves against cwd', async () => {
    await fs.writeFile(path.join(tmp, '.gmail-cli.json'), '{}');
    expect(await findGmailCliConfig({ cwd: nested, env: { GMAIL_CLI_CONFIG: '../x.json' } })).toEqual({
        path: path.join(tmp, 'a', 'x.json'),
    });
    await fs.rm(path.join(tmp, '.gmail-cli.json'));
});

test('find: lists every searched directory when there is no file', async () => {
    const found = await findGmailCliConfig({ cwd: nested, env: {} });
    if (!('searched' in found)) {
        throw new Error('expected no config file above the temp dir');
    }
    expect(found.searched.slice(0, 3)).toEqual([nested, path.join(tmp, 'a'), tmp]);
});

test('load: not found is a UsageError naming the start directory and the fix', async () => {
    const loaded = await loadGmailCliConfig({ cwd: nested, env: {} });
    if (!('error' in loaded)) {
        throw new Error('expected an error');
    }
    expect(loaded.error).toBeInstanceOf(UsageError);
    expect(loaded.error.message).toContain(nested);
    expect(loaded.error.message).toContain('clientSecret');
    expect(loaded.error.message).toContain('GMAIL_CLI_CONFIG');
});

test('load: GMAIL_CLI_CONFIG naming a missing file is an error naming that path, not a search', async () => {
    await fs.writeFile(path.join(tmp, '.gmail-cli.json'), JSON.stringify(valid));
    const loaded = await loadGmailCliConfig({ cwd: nested, env: { GMAIL_CLI_CONFIG: 'nope.json' } });
    await fs.rm(path.join(tmp, '.gmail-cli.json'));
    if (!('error' in loaded)) {
        throw new Error('expected an error');
    }
    expect(loaded.error.message).toContain(path.join(nested, 'nope.json'));
});

test('load: a valid file yields the config and its path', async () => {
    const config = {
        ...valid,
        accounts: ['a@x.pl'],
        labels: {
            groups: { status: ['AI/Done', 'AI/Todo'] },
            require: [{ when: 'AI/Done', group: 'status' }],
            archiveMarkers: ['AI/Archived'],
            views: { todo: 'label:AI-Todo' },
        },
        reply: { locale: 'pl', timeZone: 'Europe/Warsaw' },
        filters: true,
    };
    const file = await write('ok.json', config);
    expect(await loadGmailCliConfig({ cwd: nested, env: { GMAIL_CLI_CONFIG: file } })).toEqual({
        path: file,
        config,
    });
});

test('read: bad JSON gives a fixed message that never quotes the file', async () => {
    const message = await readError(`{"clientSecret": "${SECRET}", oops`);
    expect(message).toContain('not valid JSON');
});

test('read: wrong types name the field and the expected type, not the value', async () => {
    expect(await readError({ ...valid, clientSecret: 123 })).toContain('clientSecret must be a string');
    expect(await readError({ ...valid, clientId: '' })).toContain('clientId must be a non-empty string');
    expect(await readError({ clientSecret: SECRET })).toContain('clientId');
    expect(await readError({ ...valid, accounts: [SECRET, 5] })).toContain('accounts[1] must be a string');
    expect(await readError({ ...valid, reply: { locale: 5 } })).toContain('reply.locale must be a string');
    expect(await readError({ ...valid, labels: { groups: { s: SECRET } } })).toContain('labels.groups.s');
    expect(await readError({ ...valid, filters: 'yes' })).toContain('filters must be a boolean');
});

test('read: unknown keys are rejected at every level', async () => {
    expect(await readError({ ...valid, clientSecrat: SECRET })).toContain('clientSecrat');
    expect(await readError({ ...valid, labels: { group: {} } })).toContain('labels.group');
    expect(await readError({ ...valid, reply: { tz: 'x' } })).toContain('reply.tz');
});

test('read: malformed label rules are rejected with the file named', async () => {
    const message = await readError({
        ...valid,
        labels: { require: [{ when: 'A', group: 'missing' }] },
    });
    expect(message).toContain("unknown group 'missing'");
});
