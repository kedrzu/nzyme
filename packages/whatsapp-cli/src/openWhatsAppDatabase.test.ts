import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'bun:test';

import type { WhatsAppFixture } from './__fixtures__/createWhatsAppFixture.js';
import { createWhatsAppFixture } from './__fixtures__/createWhatsAppFixture.js';
import type { WhatsAppDatabase } from './openWhatsAppDatabase.js';
import { openWhatsAppDatabase } from './openWhatsAppDatabase.js';
import { WhatsAppDatabaseError } from './WhatsAppDatabaseError.js';

const fixtures: WhatsAppFixture[] = [];
const databases: WhatsAppDatabase[] = [];

afterEach(() => {
    for (const db of databases.splice(0)) {
        db.close();
    }
    for (const fixture of fixtures.splice(0)) {
        fixture.dispose();
    }
});

test('findChat matches a WhatsApp ID exactly, never a chat whose ID merely starts with its digits', async () => {
    const fixture = setup();
    const person = fixture.addChat({ name: 'Anna Nowak', jid: '48600100200@s.whatsapp.net' });
    // An old-style group that person created: its ID starts with her phone number.
    fixture.addChat({ name: 'Trip', jid: '48600100200-1600000000@g.us', kind: 'group' });
    const db = await open(fixture);

    expect(db.findChat('48600100200@s.whatsapp.net')).toMatchObject({ status: 'found', chat: { id: person } });
    expect(db.findChat('48600100299@s.whatsapp.net')).toEqual({ status: 'notFound' });
});

test('findChat takes a phone number of six digits or more, in any format, as an ID prefix', async () => {
    const fixture = setup();
    const person = fixture.addChat({ name: 'Anna', jid: '48600100200@s.whatsapp.net' });
    fixture.addChat({ name: 'Bob', jid: '48700100200@s.whatsapp.net' });
    const db = await open(fixture);

    expect(db.findChat('+48 600 100 200')).toMatchObject({ status: 'found', chat: { id: person } });
    // Five digits are too few to name anyone: not a prefix match, and no name contains them.
    expect(db.findChat('48600')).toEqual({ status: 'notFound' });
});

test('findChat matches names case- and accent-insensitively, ł included', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Łódź Żółć', jid: '1@g.us', kind: 'group' });
    const db = await open(fixture);

    expect(db.findChat('lodz zolc')).toMatchObject({ status: 'found', chat: { id: chat, kind: 'group' } });
});

test('findChat prefers the one exact name to names containing it, and reports several matches as ambiguous', async () => {
    const fixture = setup();
    const anna = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const annaNowak = fixture.addChat({ name: 'Anna Nowak', jid: '2@s.whatsapp.net' });
    const joanna = fixture.addChat({ name: 'Joanna', jid: '3@s.whatsapp.net' });
    fixture.addChat({ name: 'Anna old', jid: '4@s.whatsapp.net', removed: true });
    fixture.addMessage({ chat: joanna, time: new Date('2026-12-03T10:00:00Z'), text: 'newest' });
    fixture.addMessage({ chat: annaNowak, time: new Date('2026-12-02T10:00:00Z'), text: 'middle' });
    const db = await open(fixture);

    expect(db.findChat('ANNA')).toMatchObject({ status: 'found', chat: { id: anna } });
    const lookup = db.findChat('nna');
    expect(lookup.status).toBe('ambiguous');
    // Most recent first; the removed chat is not a candidate.
    expect(lookup.status === 'ambiguous' && lookup.candidates.map(chat => chat.id)).toEqual([joanna, annaNowak, anna]);
});

test('readMessages returns the last `limit` messages of the time range, oldest first', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const other = fixture.addChat({ name: 'Bob', jid: '2@s.whatsapp.net' });
    for (let day = 1; day <= 6; day++) {
        fixture.addMessage({ chat, time: new Date(2026, 11, day, 12), text: `day ${day}`, stanzaId: `M${day}` });
    }
    fixture.addMessage({ chat: other, time: new Date(2026, 11, 4, 12), text: 'other chat' });
    const db = await open(fixture);

    const { chat: anna } = found(db, 'Anna');
    const messages = db.readMessages({
        chat: anna,
        since: new Date(2026, 11, 2, 12),
        until: new Date(2026, 11, 6, 12),
        limit: 3,
    });

    // Day 2 is in (since is inclusive), day 6 is out (until is exclusive), and of days 2–5 the last three remain.
    expect(messages.map(message => message.text)).toEqual(['day 3', 'day 4', 'day 5']);
    expect(messages[0]).toMatchObject({
        id: 'M3',
        chat: 'Anna',
        jid: '1@s.whatsapp.net',
        time: new Date(2026, 11, 3, 12),
    });
});

test('readMessages without a chat reads every chat, and grep filters by text', async () => {
    const fixture = setup();
    const anna = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const bob = fixture.addChat({ name: 'Bob', jid: '2@s.whatsapp.net' });
    fixture.addMessage({ chat: anna, time: new Date(2026, 11, 1), text: 'Your INVOICE is attached' });
    fixture.addMessage({ chat: bob, time: new Date(2026, 11, 2), text: 'Invoice paid' });
    fixture.addMessage({ chat: bob, time: new Date(2026, 11, 3), text: 'Lunch?' });
    const db = await open(fixture);

    expect(db.readMessages({ grep: 'invoice' }).map(message => message.chat)).toEqual(['Anna', 'Bob']);
});

test('readMessages leaves out the excluded chats, and an empty exclude changes nothing', async () => {
    const fixture = setup();
    const anna = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const bob = fixture.addChat({ name: 'Bob', jid: '2@s.whatsapp.net' });
    const carol = fixture.addChat({ name: 'Carol', jid: '3@s.whatsapp.net' });
    fixture.addMessage({ chat: anna, time: new Date(2026, 11, 1), text: 'a' });
    fixture.addMessage({ chat: bob, time: new Date(2026, 11, 2), text: 'b' });
    fixture.addMessage({ chat: carol, time: new Date(2026, 11, 3), text: 'c' });
    const db = await open(fixture);
    const chats = db.listChats();
    const named = (name: string) => chats.filter(chat => chat.name === name);

    expect(db.readMessages({ exclude: [...named('Anna'), ...named('Carol')] }).map(m => m.chat)).toEqual(['Bob']);
    expect(db.readMessages({ exclude: [] }).map(m => m.chat)).toEqual(['Anna', 'Bob', 'Carol']);
    expect(db.readMessages({ chat: named('Bob')[0], exclude: named('Bob') })).toEqual([]);
});

test('listChats lists removed chats only with includeRemoved, and their messages can be excluded', async () => {
    const fixture = setup();
    const anna = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const gone = fixture.addChat({ name: 'Gone', jid: '2@g.us', kind: 'group', removed: true });
    fixture.addMessage({ chat: anna, time: new Date(2026, 11, 1), text: 'a' });
    fixture.addMessage({ chat: gone, time: new Date(2026, 11, 2), text: 'g' });
    const db = await open(fixture);

    expect(db.listChats().map(chat => chat.name)).toEqual(['Anna']);
    const all = db.listChats({ includeRemoved: true });
    expect(all.map(chat => chat.name).toSorted()).toEqual(['Anna', 'Gone']);
    expect(db.readMessages().map(m => m.chat)).toEqual(['Anna', 'Gone']);
    expect(db.readMessages({ exclude: all.filter(chat => chat.name === 'Gone') }).map(m => m.chat)).toEqual(['Anna']);
});

test('grep matches an attachment caption the line shows, not a link preview title', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const time = new Date(2026, 11, 1);
    fixture.addMessage({ chat, time, type: 1, media: { localPath: 'Media/1/photo.jpg', title: 'Sunset' } });
    fixture.addMessage({ chat, time, type: 42, media: { localPath: 'Media/1/x.bin', title: 'Sunset file' } });
    fixture.addMessage({ chat, time, text: 'https://example.com', media: { title: 'Sunset preview' } });
    fixture.addMessage({ chat, time, type: 14, media: { title: 'Sunset gone' } });
    const db = await open(fixture);

    expect(db.readMessages({ grep: 'sunset' }).map(message => message.kind)).toEqual(['image', 'file']);
});

test('an empty grep filters nothing, messages without text included', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    fixture.addMessage({ chat, time: new Date(2026, 11, 1), text: 'Hi' });
    fixture.addMessage({ chat, time: new Date(2026, 11, 2), type: 1, media: { localPath: 'Media/1/photo.jpg' } });
    const db = await open(fixture);

    expect(db.readMessages({ grep: '' })).toHaveLength(2);
});

test('the sender is me, the contact of a one-to-one chat, or the group member by name, push name or ID', async () => {
    const fixture = setup();
    const dm = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const group = fixture.addChat({ name: 'Team', jid: '9@g.us', kind: 'group' });
    const time = new Date(2026, 11, 1);
    fixture.addMessage({ chat: dm, time, text: 'a', fromMe: true });
    fixture.addMessage({ chat: dm, time, text: 'b' });
    fixture.addMessage({ chat: group, time, text: 'c', member: { name: 'Bob Builder', jid: '2@s.whatsapp.net' } });
    fixture.addMessage({
        chat: group,
        time,
        text: 'd',
        member: { name: null, jid: '3@s.whatsapp.net', pushName: 'Cid' },
    });
    fixture.addMessage({ chat: group, time, text: 'e', member: { name: null, jid: '4@s.whatsapp.net' } });
    const db = await open(fixture);

    const senders = db.readMessages().map(message => [message.text, message.sender, message.fromMe]);
    expect(senders).toEqual([
        ['a', 'me', true],
        ['b', 'Anna', false],
        ['c', 'Bob Builder', false],
        ['d', 'Cid', false],
        ['e', '4@s.whatsapp.net', false],
    ]);
});

test('attachments and other non-text messages are described in one line', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const at = (minute: number) => new Date(2026, 11, 1, 12, minute);
    fixture.addMessage({
        chat,
        time: at(1),
        type: 1,
        media: { localPath: 'Media/1/photo.jpg', content: 'jpg', size: 2048, title: 'Sunset' },
    });
    fixture.addMessage({ chat, time: at(2), type: 8, text: 'Invoice.pdf', media: { localPath: 'Media/1/x.pdf' } });
    fixture.addMessage({
        chat,
        time: at(3),
        type: 5,
        text: 'Office',
        media: { latitude: 52.2297, longitude: 21.0122 },
    });
    fixture.addMessage({ chat, time: at(4), type: 4, media: { vcardName: 'Bob' } });
    fixture.addMessage({ chat, time: at(5), type: 14, text: 'gone' });
    fixture.addMessage({ chat, time: at(6), type: 99 });
    fixture.addMessage({ chat, time: at(7), type: 11, media: { localPath: 'Media/1/anim.mp4', content: 'gif' } });
    const db = await open(fixture);

    const photo = join(fixture.dir, 'Message', 'Media/1/photo.jpg');
    const gif = join(fixture.dir, 'Message', 'Media/1/anim.mp4');
    expect(db.readMessages().map(message => [message.kind, message.text])).toEqual([
        ['image', `[image ${photo}] Sunset`],
        ['document', '[document Invoice.pdf not downloaded]'],
        ['location', '[location 52.22970,21.01220] Office'],
        ['contact', '[contact Bob]'],
        ['deleted', '[deleted]'],
        ['other', '[type 99]'],
        ['file', `[file ${gif}]`],
    ]);
    expect(db.readMessages({ limit: 7 })[0]?.file).toEqual({ path: photo, size: 2048, name: 'photo.jpg' });
    expect(db.readMessages()[1]?.file).toEqual({ path: null, size: 0, name: 'Invoice.pdf' });
});

test('readMedia lists attachments, an untyped downloaded file included, and filters by kind', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const at = (minute: number) => new Date(2026, 11, 1, 12, minute);
    fixture.addMessage({ chat, time: at(1), text: 'just text' });
    fixture.addMessage({ chat, time: at(2), type: 1, media: { localPath: 'a.jpg', content: 'a' } });
    fixture.addMessage({ chat, time: at(3), type: 8, text: 'Doc.pdf', media: { localPath: 'b.pdf', content: 'b' } });
    fixture.addMessage({ chat, time: at(4), type: 42, media: { localPath: 'c.bin', content: 'c' } });
    fixture.addMessage({ chat, time: at(5), type: 5, media: { latitude: 1, longitude: 2 } });
    const db = await open(fixture);

    const { chat: anna } = found(db, 'Anna');
    expect(db.readMedia({ chat: anna }).map(message => message.kind)).toEqual(['image', 'document', 'file']);
    expect(db.readMedia({ chat: anna, kind: 'document' }).map(message => message.kind)).toEqual(['document']);
});

test('messages still in the write-ahead log are read', async () => {
    const fixture = setup();
    const chat = fixture.addChat({ name: 'Anna', jid: '1@s.whatsapp.net' });
    const db = await open(fixture);
    // Written after the reader opened, through a writer that never checkpoints: the message is only in the WAL.
    fixture.addMessage({ chat, time: new Date(2026, 11, 1), text: 'just arrived' });

    expect(db.readMessages().map(message => message.text)).toEqual(['just arrived']);
});

test('a container without the database fails as missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'whatsapp-empty-'));
    try {
        const opening = openWhatsAppDatabase({ dir });

        await expect(opening).rejects.toBeInstanceOf(WhatsAppDatabaseError);
        await expect(opening).rejects.toMatchObject({ code: 'missing' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a database that is not the app’s fails as unreadable', async () => {
    const fixture = setup();
    fixture.db.exec('DROP TABLE ZWAMESSAGE');

    await expect(openWhatsAppDatabase({ dir: fixture.dir })).rejects.toMatchObject({ code: 'unreadable' });
});

function setup(): WhatsAppFixture {
    const fixture = createWhatsAppFixture();
    fixtures.push(fixture);
    return fixture;
}

async function open(fixture: WhatsAppFixture): Promise<WhatsAppDatabase> {
    const db = await openWhatsAppDatabase({ dir: fixture.dir });
    databases.push(db);
    return db;
}

function found(db: WhatsAppDatabase, query: string) {
    const lookup = db.findChat(query);
    if (lookup.status !== 'found') {
        throw new Error(`Expected one chat for ${query}, got ${lookup.status}`);
    }
    return lookup;
}
