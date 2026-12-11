import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { CommandScope } from '@nzyme/cli-core/Command.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';

import { LedgerDatabasePath } from '../../LedgerDatabase.js';
import { LedgerItems } from '../../LedgerItems.js';
import type { LedgerSource, LedgerSyncReport } from '../../LedgerSource.js';
import { defineWhatsAppLedgerSource } from './defineWhatsAppLedgerSource.js';
import type { ReadWhatsAppCommandParams } from './ReadWhatsAppCommand.js';
import { ReadWhatsAppCommand } from './ReadWhatsAppCommand.js';
import type { WhatsAppChats, WhatsAppMessage } from './WhatsAppTypes.js';

const NOW = new Date('2026-12-11T08:00:00Z');
const T0 = Date.parse('2026-12-01T10:00:00Z') / 1000;
const SCRIPT = '/skills/whatsapp/wa.py';
const CHATS: WhatsAppChats = {
    groups: ['Sigma Team'],
    people: [{ name: 'Frank Spiegel', jid: '491739947040@s.whatsapp.net' }],
};

let dir: string;
/** Every chat on the phone, by the name or JID the reader is asked for, private ones included. */
let phone: Map<string, WhatsAppMessage[]>;
let readCalls: ReadWhatsAppCommandParams[];

function msg(id: string, jid: string, chat: string, minutes: number, text: string, sender = 'Anna'): WhatsAppMessage {
    return { id, time: T0 + minutes * 60, chat, jid, sender, text };
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-whatsapp-'));
    readCalls = [];
    phone = new Map([
        [
            'Sigma Team',
            [
                msg('a1', '1203@g.us', 'Sigma Team', 0, 'Board meeting moved\nto Friday'),
                msg('a2', '1203@g.us', 'Sigma Team', 5, 'OK', 'me'),
            ],
        ],
        ['491739947040@s.whatsapp.net', [msg('b1', '491739947040@s.whatsapp.net', 'Frank', 1, 'Call me')]],
        ['Family', [msg('p1', '4812@g.us', 'Family', 2, 'Dinner?')]],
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
        { script: SCRIPT, chat: 'Sigma Team', since: null },
        { script: SCRIPT, chat: '491739947040@s.whatsapp.net', since: null },
    ]);
    expect(ledger.items().map(item => [item.placeName, item.place, item.author, item.title, item.link])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved', null],
        ['Frank Spiegel', '491739947040@s.whatsapp.net', 'Anna', 'Call me', null],
        ['Sigma Team', '1203@g.us', 'me', 'OK', null],
    ]);
});

test('the next sync goes on from the newest stored message of each chat', async () => {
    const source = listedSource(CHATS);
    await createLedger().sync(source);
    phone.get('Sigma Team')?.push(msg('a3', '1203@g.us', 'Sigma Team', 60, 'Agenda attached'));
    readCalls = [];

    const report = await createLedger().sync(source);

    expect(report.lines).toEqual(['1 new items from 2 chats']);
    expect(readCalls.map(call => call.since?.getTime())).toEqual([(T0 + 5 * 60) * 1000, (T0 + 60) * 1000]);
});

test('a listed chat not found is reported, and the other chats are still read', async () => {
    phone.delete('Sigma Team');

    const report = await createLedger().sync(listedSource(CHATS));

    expect(report).toEqual({
        lines: ['1 new items from 1 chats'],
        gaps: ['Sigma Team: no chat, or more than one, matches "Sigma Team"'],
    });
});

test('a chat the reader matched that is not the listed one is not stored', async () => {
    // A name fragment would match a private chat: the reader answers with it, the sync drops it.
    phone.set('Family', [msg('p1', '4812@g.us', 'Family and friends', 2, 'Dinner?')]);
    const ledger = createLedger();

    const report = await ledger.sync(listedSource({ groups: ['Family'], people: [] }));

    expect(report.gaps).toEqual(['Family: "Family" matched another chat, which is not read']);
    expect(ledger.items()).toEqual([]);
});

test('reading every chat stores the chats it was never told about, each message at its own chat', async () => {
    const ledger = createLedger();

    const report = await ledger.sync(allChatsSource());

    expect(report).toEqual({ lines: ['4 new items from 3 chats'] });
    expect(readCalls).toEqual([{ script: SCRIPT, since: null }]);
    expect(ledger.items().map(item => [item.placeName, item.place, item.author, item.title])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved'],
        ['Frank', '491739947040@s.whatsapp.net', 'Anna', 'Call me'],
        ['Family', '4812@g.us', 'Anna', 'Dinner?'],
        ['Sigma Team', '1203@g.us', 'me', 'OK'],
    ]);
});

test('reading every chat again goes on from the newest stored message and adds nothing twice', async () => {
    const source = allChatsSource();
    await createLedger().sync(source);
    phone
        .get('Family')
        ?.push(
            msg('p2', '4812@g.us', 'Family', 5, 'Same minute as the newest'),
            msg('p3', '4812@g.us', 'Family', 9, 'Later'),
        );
    readCalls = [];
    const ledger = createLedger();

    const report = await ledger.sync(source);

    expect(readCalls.map(call => call.since?.getTime())).toEqual([(T0 + 5 * 60) * 1000]);
    expect(report).toEqual({ lines: ['2 new items from 2 chats'] });
    expect(ledger.items().map(item => item.title)).toEqual([
        'Board meeting moved',
        'Call me',
        'Dinner?',
        'OK',
        'Same minute as the newest',
        'Later',
    ]);
});

function listedSource(chats: WhatsAppChats) {
    return defineWhatsAppLedgerSource({ script: SCRIPT, chats: () => Promise.resolve(chats) });
}

function allChatsSource() {
    return defineWhatsAppLedgerSource({ script: SCRIPT, chats: 'all' });
}

/**
 * The ledger in this test's file, read through a fake phone that answers as `wa.py` does: one chat by its name or JID
 * (`null` when none matches), or every chat at once; each from `since` on. One per command run, as the CLI makes them.
 */
function createLedger() {
    const { container } = createTestContainer();
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    container.set(ReadWhatsAppCommand, (params: ReadWhatsAppCommandParams) => {
        readCalls.push(params);
        const messages =
            params.chat === undefined
                ? [...phone.values()].flat().toSorted((a, b) => a.time - b.time)
                : phone.get(params.chat);
        const since = params.since;
        return Promise.resolve(
            messages ? messages.filter(message => !since || message.time * 1000 >= since.getTime()) : null,
        );
    });

    return {
        sync: (source: LedgerSource): Promise<LedgerSyncReport> =>
            container.createChild(CommandScope).resolve(source).sync(NOW),
        items: () => container.resolve(LedgerItems).list({ limit: 100 }).items,
    };
}
