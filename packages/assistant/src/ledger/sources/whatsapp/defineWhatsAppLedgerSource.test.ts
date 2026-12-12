import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { CommandScope } from '@nzyme/cli-core/Command.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';
import type { WhatsAppDatabase } from '@nzyme/whatsapp-cli/openWhatsAppDatabase.js';
import { foldText } from '@nzyme/whatsapp-cli/utils/foldText.js';
import { WhatsAppDatabaseError } from '@nzyme/whatsapp-cli/WhatsAppDatabaseError.js';
import type { WhatsAppChat, WhatsAppChatLookup, WhatsAppMessage } from '@nzyme/whatsapp-cli/WhatsAppTypes.js';

import { LedgerDatabasePath } from '../../LedgerDatabase.js';
import { LedgerItems } from '../../LedgerItems.js';
import type { LedgerSource, LedgerSyncReport } from '../../LedgerSource.js';
import { defineWhatsAppLedgerSource } from './defineWhatsAppLedgerSource.js';
import { OpenWhatsAppDatabaseCommand } from './OpenWhatsAppDatabaseCommand.js';
import type { WhatsAppChats } from './WhatsAppTypes.js';

const NOW = new Date('2026-12-11T08:00:00Z');
const T0 = Date.parse('2026-12-01T10:00:00Z');
const CHATS: WhatsAppChats = {
    groups: ['Sigma Team'],
    people: [{ name: 'Frank Spiegel', jid: '491739947040@s.whatsapp.net' }],
};

let dir: string;
/** Every chat on the phone, by its JID, private ones included. */
let phone: Map<string, { name: string; messages: WhatsAppMessage[] }>;
/** What each sync read: the chat's name, or `*` for every chat, and from when. */
let readCalls: { chat: string; since: Date | undefined }[];
/** How many databases the syncs opened and have not closed. */
let openDatabases: number;

function msg(id: string, jid: string, chat: string, minutes: number, text: string, sender = 'Anna'): WhatsAppMessage {
    return {
        id,
        time: new Date(T0 + minutes * 60_000),
        chat,
        jid,
        fromMe: sender === 'me',
        sender,
        kind: 'text',
        text,
        file: null,
    };
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-whatsapp-'));
    readCalls = [];
    openDatabases = 0;
    phone = new Map([
        [
            '1203@g.us',
            {
                name: 'Sigma Team',
                messages: [
                    msg('a1', '1203@g.us', 'Sigma Team', 0, 'Board meeting moved\nto Friday'),
                    msg('a2', '1203@g.us', 'Sigma Team', 5, 'OK', 'me'),
                ],
            },
        ],
        [
            '491739947040@s.whatsapp.net',
            { name: 'Frank', messages: [msg('b1', '491739947040@s.whatsapp.net', 'Frank', 1, 'Call me')] },
        ],
        ['4812@g.us', { name: 'Family', messages: [msg('p1', '4812@g.us', 'Family', 2, 'Dinner?')] }],
    ]);
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

test('only the listed chats are read, each message an item placed in its chat', async () => {
    const ledger = createLedger();

    const report = await ledger.sync(listedSource(CHATS));

    expect(report).toEqual({ lines: ['3 new items from 2 chats'], gaps: [] });
    expect(readCalls).toEqual([
        { chat: 'Sigma Team', since: undefined },
        { chat: 'Frank', since: undefined },
    ]);
    expect(ledger.items().map(item => [item.placeName, item.place, item.author, item.title, item.link])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved', null],
        ['Frank Spiegel', '491739947040@s.whatsapp.net', 'Anna', 'Call me', null],
        ['Sigma Team', '1203@g.us', 'me', 'OK', null],
    ]);
    expect(openDatabases).toBe(0);
});

test('the next sync goes on from the newest stored message of each chat', async () => {
    const source = listedSource(CHATS);
    await createLedger().sync(source);
    phone.get('1203@g.us')?.messages.push(msg('a3', '1203@g.us', 'Sigma Team', 60, 'Agenda attached'));
    readCalls = [];

    const report = await createLedger().sync(source);

    expect(report.lines).toEqual(['1 new items from 2 chats']);
    expect(readCalls.map(call => call.since?.getTime())).toEqual([T0 + 5 * 60_000, T0 + 60_000]);
});

test('a listed chat not found is reported, and the other chats are still read', async () => {
    phone.delete('1203@g.us');

    const report = await createLedger().sync(listedSource(CHATS));

    expect(report).toEqual({
        lines: ['1 new items from 1 chats'],
        gaps: ['Sigma Team: no chat matches "Sigma Team"'],
    });
});

test('a listed chat matched by more than one chat is reported, and none of them is read', async () => {
    phone.set('1299@g.us', { name: 'Sigma Team Board', messages: [] });
    phone.set('1300@g.us', { name: 'Sigma Team Sales', messages: [] });
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Sigma'], people: [] }));

    expect(report.gaps).toEqual(['Sigma: 3 chats match "Sigma"']);
    expect(readCalls).toEqual([]);
});

test('a chat the reader matched that is not the listed one is not read', async () => {
    // A name fragment would match a private chat: the reader finds it, the sync leaves it unread.
    phone.set('4812@g.us', {
        name: 'Family and friends',
        messages: [msg('p1', '4812@g.us', 'Family and friends', 2, 'Dinner?')],
    });
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Family'], people: [] }));

    expect(report.gaps).toEqual(['Family: "Family" matched another chat, which is not read']);
    expect(readCalls).toEqual([]);
    expect(ledger.items()).toEqual([]);
});

test('a listed group is not satisfied by a one-to-one chat whose contact has its name', async () => {
    // The group is gone (left or deleted), and a contact named like it is the only chat the reader finds.
    phone.delete('4812@g.us');
    phone.set('48500@s.whatsapp.net', {
        name: 'Family',
        messages: [msg('d1', '48500@s.whatsapp.net', 'Family', 2, 'Private')],
    });
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Family'], people: [] }));

    expect(report.gaps).toEqual(['Family: "Family" matched another chat, which is not read']);
    expect(readCalls).toEqual([]);
    expect(ledger.items()).toEqual([]);
});

test('a listed group goes on from its own newest message, not from another chat stored under its name', async () => {
    // A listed person under the group's name, with a message newer than all of the group's.
    const person = { name: 'Sigma Team', jid: '48600@s.whatsapp.net' };
    phone.set(person.jid, { name: 'Zoe', messages: [msg('z1', person.jid, 'Zoe', 30, 'Hi')] });
    await createLedger().sync(listedSource({ groups: [], people: [person] }));
    readCalls = [];
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Sigma Team'], people: [person] }));

    expect(report.lines).toEqual(['2 new items from 2 chats']);
    expect(readCalls[0]).toEqual({ chat: 'Sigma Team', since: undefined });
});

test('a listed group name matches the chat regardless of diacritics, ł included', async () => {
    phone.set('1400@g.us', { name: 'Łódź', messages: [msg('l1', '1400@g.us', 'Łódź', 3, 'Cześć')] });
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Lodz'], people: [] }));

    expect(report).toEqual({ lines: ['1 new items from 1 chats'], gaps: [] });
    expect(ledger.items().map(item => [item.place, item.title])).toEqual([['1400@g.us', 'Cześć']]);
});

test('a WhatsApp database that cannot be opened fails the source with what to do', async () => {
    const message =
        'No WhatsApp database at /x/ChatStorage.sqlite - is the WhatsApp desktop app installed and logged in?';
    const ledger = createLedger(() => Promise.reject(new WhatsAppDatabaseError('missing', message)));

    await expect(ledger.sync(allChatsSource())).rejects.toThrow(message);
});

test('reading every chat stores the chats it was never told about, each message at its own chat', async () => {
    const ledger = createLedger();

    const report = await ledger.sync(allChatsSource());

    expect(report).toEqual({ lines: ['4 new items from 3 chats'] });
    expect(readCalls).toEqual([{ chat: '*', since: undefined }]);
    expect(ledger.items().map(item => [item.placeName, item.place, item.author, item.title])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved'],
        ['Frank', '491739947040@s.whatsapp.net', 'Anna', 'Call me'],
        ['Family', '4812@g.us', 'Anna', 'Dinner?'],
        ['Sigma Team', '1203@g.us', 'me', 'OK'],
    ]);
    expect(openDatabases).toBe(0);
});

test('reading every chat again goes on from the newest stored message and adds nothing twice', async () => {
    const source = allChatsSource();
    await createLedger().sync(source);
    phone
        .get('4812@g.us')
        ?.messages.push(
            msg('p2', '4812@g.us', 'Family', 5, 'Same time as the newest'),
            msg('p3', '4812@g.us', 'Family', 9, 'Later'),
        );
    readCalls = [];
    const ledger = createLedger();

    const report = await ledger.sync(source);

    expect(readCalls.map(call => call.since?.getTime())).toEqual([T0 + 5 * 60_000]);
    expect(report).toEqual({ lines: ['2 new items from 2 chats'] });
    expect(ledger.items().map(item => item.title)).toEqual([
        'Board meeting moved',
        'Call me',
        'Dinner?',
        'OK',
        'Same time as the newest',
        'Later',
    ]);
});

function listedSource(chats: WhatsAppChats) {
    return defineWhatsAppLedgerSource({ chats: () => Promise.resolve(chats) });
}

function allChatsSource() {
    return defineWhatsAppLedgerSource({ chats: 'all' });
}

/**
 * The ledger in this test's file, reading a fake phone (`open`; by default {@link openPhone}). One per command run, as
 * the CLI makes them.
 */
function createLedger(open: () => Promise<WhatsAppDatabase> = () => Promise.resolve(openPhone())) {
    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    container.set(OpenWhatsAppDatabaseCommand, open);

    return {
        sync: (source: LedgerSource): Promise<LedgerSyncReport> =>
            container.createChild(CommandScope).resolve(source).sync(NOW),
        items: () => container.resolve(LedgerItems).list({ limit: 100 }).items,
    };
}

/**
 * The phone as the desktop app's database answers for it: a chat found by its exact JID, or by a name fragment (an
 * exact name winning), names compared folded as the reader does; messages oldest first, from `since` on.
 */
function openPhone(): WhatsAppDatabase {
    openDatabases++;
    const chats: WhatsAppChat[] = [...phone].map(([jid, chat], index) => ({
        id: index,
        name: chat.name,
        jid,
        kind: jid.endsWith('@g.us') ? 'group' : 'dm',
        lastMessageTime: null,
        messageCount: chat.messages.length,
    }));
    return {
        listChats: () => chats,
        findChat,
        readMessages({ chat, since } = {}) {
            readCalls.push({ chat: chat?.name ?? '*', since });
            const messages = chat
                ? (phone.get(chat.jid)?.messages ?? [])
                : [...phone.values()].flatMap(c => c.messages);
            return messages
                .filter(message => !since || message.time >= since)
                .toSorted((a, b) => a.time.getTime() - b.time.getTime());
        },
        readMedia: () => [],
        close: () => {
            openDatabases--;
        },
    };

    function findChat(query: string): WhatsAppChatLookup {
        const matching = chats.filter(chat =>
            query.includes('@') ? chat.jid === query : foldText(chat.name ?? '').includes(foldText(query)),
        );
        const exact = matching.filter(chat => foldText(chat.name ?? '') === foldText(query));
        const found = exact.length === 1 ? exact[0] : matching.length === 1 ? matching[0] : undefined;
        if (found) {
            return { status: 'found', chat: found };
        }
        return matching.length === 0 ? { status: 'notFound' } : { status: 'ambiguous', candidates: matching };
    }
}
