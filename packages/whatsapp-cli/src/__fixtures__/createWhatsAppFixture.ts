/**
 * A stand-in for the WhatsApp desktop app's group container: a `ChatStorage.sqlite` with the tables and columns the
 * reader uses, in write-ahead-log mode as the app keeps it, and downloaded attachments under `Message/`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { WhatsAppChatKind } from '../WhatsAppTypes.js';

/** A chat to add. */
export interface FixtureChat {
    name: string | null;
    jid: string;
    kind?: WhatsAppChatKind;
    removed?: boolean;
}

/** A message to add. */
export interface FixtureMessage {
    chat: number;
    time: Date;
    /** `ZMESSAGETYPE`; 0 (text) by default. */
    type?: number;
    text?: string;
    fromMe?: boolean;
    stanzaId?: string;
    /** The group member who sent it. */
    member?: { name: string | null; jid: string; pushName?: string };
    media?: FixtureMedia;
}

/** A message's `ZWAMEDIAITEM` row. */
export interface FixtureMedia {
    /** Relative to `Message/`. */
    localPath?: string;
    /** Written at `localPath` when set; without it the file is "not downloaded". */
    content?: string;
    size?: number;
    title?: string;
    vcardName?: string;
    latitude?: number;
    longitude?: number;
}

/** The fixture's container and the writes that fill it. */
export interface WhatsAppFixture {
    /** Pass as `dir` to the reader. */
    dir: string;
    /** The writing connection, still open: what it writes stays in the WAL until it closes. */
    db: DatabaseSync;
    addChat(chat: FixtureChat): number;
    addMessage(message: FixtureMessage): number;
    /** Closes the writer and deletes the container. */
    dispose(): void;
}

const APPLE_EPOCH = 978_307_200;

const SESSION_TYPES: Record<WhatsAppChatKind, number> = { dm: 0, group: 1, broadcast: 2, status: 3, community: 4 };

/** Creates an empty container in a temp folder. */
export function createWhatsAppFixture(): WhatsAppFixture {
    const dir = mkdtempSync(join(tmpdir(), 'whatsapp-fixture-'));
    const db = new DatabaseSync(join(dir, 'ChatStorage.sqlite'));
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA wal_autocheckpoint = 0;
        CREATE TABLE ZWACHATSESSION (Z_PK INTEGER PRIMARY KEY, ZPARTNERNAME TEXT, ZCONTACTJID TEXT,
            ZSESSIONTYPE INTEGER, ZLASTMESSAGEDATE REAL, ZREMOVED INTEGER);
        CREATE TABLE ZWAMESSAGE (Z_PK INTEGER PRIMARY KEY, ZSTANZAID TEXT, ZMESSAGEDATE REAL, ZISFROMME INTEGER,
            ZMESSAGETYPE INTEGER, ZTEXT TEXT, ZCHATSESSION INTEGER, ZGROUPMEMBER INTEGER, ZMEDIAITEM INTEGER);
        CREATE TABLE ZWAGROUPMEMBER (Z_PK INTEGER PRIMARY KEY, ZCONTACTNAME TEXT, ZMEMBERJID TEXT);
        CREATE TABLE ZWAPROFILEPUSHNAME (Z_PK INTEGER PRIMARY KEY, ZJID TEXT, ZPUSHNAME TEXT);
        CREATE TABLE ZWAMEDIAITEM (Z_PK INTEGER PRIMARY KEY, ZMEDIALOCALPATH TEXT, ZFILESIZE INTEGER, ZTITLE TEXT,
            ZVCARDNAME TEXT, ZLATITUDE REAL, ZLONGITUDE REAL);
    `);

    return { dir, db, addChat, addMessage, dispose };

    function addChat(chat: FixtureChat): number {
        const result = db
            .prepare(
                'INSERT INTO ZWACHATSESSION (ZPARTNERNAME, ZCONTACTJID, ZSESSIONTYPE, ZREMOVED) VALUES (?, ?, ?, ?)',
            )
            .run(chat.name, chat.jid, SESSION_TYPES[chat.kind ?? 'dm'], chat.removed ? 1 : 0);
        return Number(result.lastInsertRowid);
    }

    function addMessage(message: FixtureMessage): number {
        const time = message.time.getTime() / 1000 - APPLE_EPOCH;
        let member: number | null = null;
        if (message.member) {
            const { name, jid, pushName } = message.member;
            member = insert('INSERT INTO ZWAGROUPMEMBER (ZCONTACTNAME, ZMEMBERJID) VALUES (?, ?)', name, jid);
            if (pushName != null) {
                insert('INSERT INTO ZWAPROFILEPUSHNAME (ZJID, ZPUSHNAME) VALUES (?, ?)', jid, pushName);
            }
        }

        let media: number | null = null;
        if (message.media) {
            const { localPath, content, size, title, vcardName, latitude, longitude } = message.media;
            if (localPath != null && content != null) {
                const file = join(dir, 'Message', localPath);
                mkdirSync(dirname(file), { recursive: true });
                writeFileSync(file, content);
            }
            media = insert(
                `INSERT INTO ZWAMEDIAITEM (ZMEDIALOCALPATH, ZFILESIZE, ZTITLE, ZVCARDNAME, ZLATITUDE, ZLONGITUDE)
                VALUES (?, ?, ?, ?, ?, ?)`,
                localPath ?? null,
                size ?? null,
                title ?? null,
                vcardName ?? null,
                latitude ?? null,
                longitude ?? null,
            );
        }

        const id = insert(
            `INSERT INTO ZWAMESSAGE (ZSTANZAID, ZMESSAGEDATE, ZISFROMME, ZMESSAGETYPE, ZTEXT, ZCHATSESSION, ZGROUPMEMBER,
                ZMEDIAITEM) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            message.stanzaId ?? null,
            time,
            message.fromMe ? 1 : 0,
            message.type ?? 0,
            message.text ?? null,
            message.chat,
            member,
            media,
        );
        db.prepare(
            'UPDATE ZWACHATSESSION SET ZLASTMESSAGEDATE = max(coalesce(ZLASTMESSAGEDATE, 0), ?) WHERE Z_PK = ?',
        ).run(time, message.chat);
        return id;
    }

    function insert(sql: string, ...values: (string | number | null)[]): number {
        return Number(db.prepare(sql).run(...values).lastInsertRowid);
    }

    function dispose() {
        db.close();
        rmSync(dir, { recursive: true, force: true });
    }
}
