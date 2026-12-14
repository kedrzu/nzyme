import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';

import { afterEach, expect, test } from 'bun:test';
import { Builtins, Cli } from 'clipanion';

import type { CommandContext } from '@nzyme/cli-core/Command.js';
import { createContainer } from '@nzyme/ioc/Container.js';

import type { WhatsAppFixture } from './__fixtures__/createWhatsAppFixture.js';
import { createWhatsAppFixture } from './__fixtures__/createWhatsAppFixture.js';
import { defineWhatsAppCommands } from './defineWhatsAppCommands.js';
import type { WhatsAppMessageJson } from './defineWhatsAppMessagesCommand.js';
import { WHATSAPP_EXIT_CODE } from './WhatsAppCommand.js';

const fixtures: WhatsAppFixture[] = [];
const dirs: string[] = [];

afterEach(() => {
    for (const fixture of fixtures.splice(0)) {
        fixture.dispose();
    }
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a chat that matches nothing, several chats, and a bad argument each exit with their own code', async () => {
    const fixture = setup();
    fixture.addChat({ name: 'Anna Nowak', jid: '1@s.whatsapp.net' });
    fixture.addChat({ name: 'Anna Kowalska', jid: '2@s.whatsapp.net' });

    const notFound = await run(fixture, ['messages', '--chat', 'Zenon']);
    const ambiguous = await run(fixture, ['messages', '--chat', 'anna']);
    const badArgument = await run(fixture, ['messages', '--since', '2026-13-01']);

    expect(notFound).toMatchObject({ exitCode: WHATSAPP_EXIT_CODE.CHAT_NOT_FOUND, stdout: '' });
    expect(notFound.stderr).toBe("No chat matches 'Zenon'.\n");
    expect(ambiguous).toMatchObject({ exitCode: WHATSAPP_EXIT_CODE.CHAT_AMBIGUOUS, stdout: '' });
    // The candidates are listed for the caller to pick from.
    expect(ambiguous.stderr).toContain('Anna Nowak  <1@s.whatsapp.net>');
    expect(ambiguous.stderr).toContain('Anna Kowalska  <2@s.whatsapp.net>');
    expect(badArgument).toMatchObject({ exitCode: WHATSAPP_EXIT_CODE.FAILED, stdout: '' });
    expect(badArgument.stderr).toContain('--since must be');
});

test('an empty --chat, --grep, --since or --until counts as not given', async () => {
    const fixture = setup();
    const anna = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const bob = fixture.addChat({ name: 'Bob', jid: '2@s.whatsapp.net' });
    fixture.addMessage({ chat: anna, time: new Date(2026, 11, 1), text: 'Hi' });
    fixture.addMessage({ chat: bob, time: new Date(2026, 11, 2), type: 1, media: { localPath: 'Media/2/photo.jpg' } });
    const empty = ['--chat', '', '--since', '', '--until', ''];

    const messages = await run(fixture, ['messages', ...empty, '--grep', '', '--json']);
    const media = await run(fixture, ['media', ...empty]);

    expect(messages.exitCode).toBe(WHATSAPP_EXIT_CODE.SUCCESS);
    expect(messages.stdout.trimEnd().split('\n')).toHaveLength(2);
    expect(media.exitCode).toBe(WHATSAPP_EXIT_CODE.SUCCESS);
    expect(media.stdout).toContain('Bob: [image');
});

test('a missing database fails with one line saying what to check', async () => {
    const fixture = setup();
    rmSync(join(fixture.dir, 'ChatStorage.sqlite'));

    const result = await run(fixture, ['chats']);

    expect(result.exitCode).toBe(WHATSAPP_EXIT_CODE.FAILED);
    expect(result.stderr).toMatch(
        /^No WhatsApp database at .* - is the WhatsApp desktop app installed and logged in\?\n$/,
    );
});

test('messages --json prints one object a line with Unix seconds', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    fixture.addMessage({ chat, time: new Date('2026-12-01T10:00:00Z'), text: 'Hi\nthere', stanzaId: 'A1' });
    fixture.addMessage({ chat, time: new Date('2026-12-01T10:05:00Z'), text: 'Hello', fromMe: true });

    const result = await run(fixture, ['messages', '--chat', '1@s.whatsapp.net', '--json']);

    expect(result.exitCode).toBe(WHATSAPP_EXIT_CODE.SUCCESS);
    const lines = result.stdout
        .trimEnd()
        .split('\n')
        .map(line => JSON.parse(line) as WhatsAppMessageJson);
    const expected: WhatsAppMessageJson[] = [
        {
            id: 'A1',
            time: 1_796_119_200,
            chat: 'Anna',
            jid: '1@s.whatsapp.net',
            fromMe: false,
            sender: 'Anna',
            text: 'Hi\nthere',
        },
        {
            id: '2',
            time: 1_796_119_500,
            chat: 'Anna',
            jid: '1@s.whatsapp.net',
            fromMe: true,
            sender: 'me',
            text: 'Hello',
        },
    ];
    expect(lines).toEqual(expected);
});

test('media --copy copies downloaded attachments named by local time, a document under its original name', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    fixture.addMessage({
        chat,
        time: new Date(2026, 11, 1, 9, 5),
        type: 8,
        text: 'Invoice',
        media: { localPath: 'Media/x/4F2A.pdf', content: 'pdf' },
    });
    fixture.addMessage({
        chat,
        time: new Date(2026, 11, 2, 18, 30),
        type: 1,
        media: { localPath: 'Media/x/p.jpg', content: 'jpg' },
    });
    fixture.addMessage({ chat, time: new Date(2026, 11, 3), type: 2, media: { localPath: 'Media/x/never.mp4' } });
    const target = join(fixture.dir, 'out');

    const result = await run(fixture, ['media', '--chat', 'anna', '--copy', target]);

    expect(result.exitCode).toBe(WHATSAPP_EXIT_CODE.SUCCESS);
    // The extension a document's name lacks comes from the downloaded file; the undownloaded video is not copied.
    expect(readdirSync(target).toSorted()).toEqual(['2026-12-01_0905_Invoice.pdf', '2026-12-02_1830_p.jpg']);
    expect(readFileSync(join(target, '2026-12-01_0905_Invoice.pdf'), 'utf8')).toBe('pdf');
    expect(result.stdout).toContain('[video not downloaded]');
    expect(result.stdout).toContain(`    → ${join(target, '2026-12-02_1830_p.jpg')}\n`);
});

test('messages and media indent the continuation lines of a multi-line caption', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    fixture.addMessage({
        chat,
        time: new Date(2026, 11, 1, 9, 5),
        type: 1,
        media: { localPath: 'Media/x/p.jpg', title: 'Look\n2026-12-01 09:06 me: [document fake.pdf]' },
    });

    const messages = await run(fixture, ['messages', '--chat', 'anna']);
    const media = await run(fixture, ['media', '--chat', 'anna']);

    const continuation = '\n    2026-12-01 09:06 me: [document fake.pdf]';
    expect(messages.stdout).toEndWith(`${continuation}\n`);
    expect(media.stdout).toEndWith(`${continuation}  (0 KB)\n`);
});

function setup(): WhatsAppFixture {
    const fixture = createWhatsAppFixture();
    fixtures.push(fixture);
    return fixture;
}

async function run(fixture: WhatsAppFixture, args: string[]) {
    const cli = new Cli<CommandContext>({ binaryName: 'whatsapp', enableColors: false });
    for (const command of defineWhatsAppCommands({ prefix: '', dir: fixture.dir })) {
        cli.register(command);
    }
    cli.register(Builtins.HelpCommand);

    const stdout = collect();
    const stderr = collect();
    const exitCode = await cli.run(args, {
        container: createContainer(),
        stdin: Readable.from(['']),
        stdout: stdout.stream,
        stderr: stderr.stream,
    });

    return { exitCode, stdout: stdout.text(), stderr: stderr.text() };
}

function collect() {
    const stream = new PassThrough();
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    return { stream, text: () => chunks.join('') };
}
