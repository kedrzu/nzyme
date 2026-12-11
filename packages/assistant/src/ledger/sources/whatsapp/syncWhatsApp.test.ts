import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { LedgerDb } from '../../openLedgerDatabase.js';
import { openLedgerDatabase } from '../../openLedgerDatabase.js';
import { listLedgerItems } from '../../store/listLedgerItems.js';
import { syncAllWhatsAppChats } from './syncAllWhatsAppChats.js';
import { syncWhatsApp } from './syncWhatsApp.js';
import type { WhatsAppAllChatsReader, WhatsAppChats, WhatsAppMessage, WhatsAppReader } from './WhatsAppTypes.js';

const NOW = new Date('2026-12-11T08:00:00Z');
const T0 = Date.parse('2026-12-01T10:00:00Z') / 1000;
const CHATS: WhatsAppChats = {
    groups: ['Sigma Team'],
    people: [{ name: 'Frank Spiegel', jid: '491739947040@s.whatsapp.net' }],
};

let dir: string;
let db: LedgerDb;
/** Every chat on the phone, by the name or JID the reader is asked for, private ones included. */
let phone: Map<string, WhatsAppMessage[]>;
let readCalls: { chat: string; since: Date | null }[];

function msg(id: string, jid: string, chat: string, minutes: number, text: string, sender = 'Anna'): WhatsAppMessage {
    return { id, time: T0 + minutes * 60, chat, jid, sender, text };
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ledger-whatsapp-'));
    db = openLedgerDatabase(join(dir, 'ledger.sqlite'));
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

const read: WhatsAppReader = (chat, since) => {
    readCalls.push({ chat, since });
    const messages = phone.get(chat);
    return Promise.resolve(
        messages ? messages.filter(message => !since || message.time * 1000 >= since.getTime()) : null,
    );
};

function sync(chats = CHATS) {
    return syncWhatsApp(read, db, { source: 'whatsapp', chats, now: NOW });
}

function items() {
    return listLedgerItems(db, { limit: 100 }).items;
}

test('only the listed chats are read, each message an item placed in its chat', async () => {
    const result = await sync();

    expect(result).toEqual({ chats: 2, added: 3, missing: [] });
    expect(readCalls.map(call => call.chat)).toEqual(['Sigma Team', '491739947040@s.whatsapp.net']);
    expect(items().map(item => [item.placeName, item.place, item.author, item.title, item.link])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved', null],
        ['Frank Spiegel', '491739947040@s.whatsapp.net', 'Anna', 'Call me', null],
        ['Sigma Team', '1203@g.us', 'me', 'OK', null],
    ]);
});

test('the next sync goes on from the newest stored message of each chat', async () => {
    await sync();
    phone.get('Sigma Team')?.push(msg('a3', '1203@g.us', 'Sigma Team', 60, 'Agenda attached'));
    readCalls = [];

    const result = await sync();

    expect(result.added).toBe(1);
    expect(readCalls.map(call => call.since?.getTime())).toEqual([(T0 + 5 * 60) * 1000, (T0 + 60) * 1000]);
});

test('a listed chat not found is reported, and the other chats are still read', async () => {
    phone.delete('Sigma Team');

    const result = await sync();

    expect(result).toEqual({
        chats: 1,
        added: 1,
        missing: ['Sigma Team: no chat, or more than one, matches "Sigma Team"'],
    });
});

test('a chat the reader matched that is not the listed one is not stored', async () => {
    // A name fragment would match a private chat: the reader answers with it, the sync drops it.
    phone.set('Family', [msg('p1', '4812@g.us', 'Family and friends', 2, 'Dinner?')]);

    const result = await sync({ groups: ['Family'], people: [] });

    expect(result.missing).toEqual(['Family: "Family" matched another chat, which is not read']);
    expect(items()).toEqual([]);
});

/** Every chat on the phone at once, from `since` on, as `wa.py` reads them without `--chat`. */
const readAll: WhatsAppAllChatsReader = since => {
    readCalls.push({ chat: '*', since });
    const messages = [...phone.values()].flat().toSorted((a, b) => a.time - b.time);
    return Promise.resolve(messages.filter(message => !since || message.time * 1000 >= since.getTime()));
};

function syncAll() {
    return syncAllWhatsAppChats(readAll, db, { source: 'whatsapp', now: NOW });
}

test('reading every chat stores the chats it was never told about, each message at its own chat', async () => {
    const result = await syncAll();

    expect(result).toEqual({ chats: 3, added: 4 });
    expect(items().map(item => [item.placeName, item.place, item.author, item.title])).toEqual([
        ['Sigma Team', '1203@g.us', 'Anna', 'Board meeting moved'],
        ['Frank', '491739947040@s.whatsapp.net', 'Anna', 'Call me'],
        ['Family', '4812@g.us', 'Anna', 'Dinner?'],
        ['Sigma Team', '1203@g.us', 'me', 'OK'],
    ]);
});

test('reading every chat again goes on from the newest stored message and adds nothing twice', async () => {
    await syncAll();
    phone
        .get('Family')
        ?.push(
            msg('p2', '4812@g.us', 'Family', 5, 'Same minute as the newest'),
            msg('p3', '4812@g.us', 'Family', 9, 'Later'),
        );
    readCalls = [];

    const result = await syncAll();

    expect(readCalls.map(call => call.since?.getTime())).toEqual([(T0 + 5 * 60) * 1000]);
    expect(result).toEqual({ chats: 2, added: 2 });
    expect(items().map(item => item.title)).toEqual([
        'Board meeting moved',
        'Call me',
        'Dinner?',
        'OK',
        'Same minute as the newest',
        'Later',
    ]);
});
