import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from 'node:sqlite';

import { assertNever } from '@nzyme/utils/assertNever.js';

import type {
    WhatsAppChat,
    WhatsAppChatKind,
    WhatsAppChatLookup,
    WhatsAppFile,
    WhatsAppMediaKind,
    WhatsAppMessage,
    WhatsAppMessageKind,
} from './WhatsAppTypes.js';
import { foldText } from './utils/foldText.js';
import { WhatsAppDatabaseError } from './WhatsAppDatabaseError.js';

/** Options of {@link openWhatsAppDatabase}. */
export interface OpenWhatsAppDatabaseOptions {
    /**
     * The app's group container, holding `ChatStorage.sqlite` and the attachments under `Message/`. Default
     * `~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared`.
     */
    dir?: string;
}

/** Params of {@link WhatsAppDatabase.listChats}. */
export interface ListWhatsAppChatsParams {
    /** Only the chats this query matches, as {@link WhatsAppDatabase.findChat} matches them. */
    query?: string;
    /** At most this many, the most recent. All of them by default. */
    limit?: number;
    /**
     * Chats the app marks removed too; hidden by default. Their messages are still in the database, so a reader that
     * must leave a chat out by what it is lists them to find it.
     */
    includeRemoved?: boolean;
}

/** Params of {@link WhatsAppDatabase.readMessages}. */
export interface ReadWhatsAppMessagesParams {
    /** Only this chat's messages; every chat's by default. */
    chat?: WhatsAppChat;
    /**
     * Chats whose messages are left out; skipped when empty. Together with a `chat` that is in it, nothing is
     * returned. It names the chats the caller listed: a chat created after the list was read is not in it.
     */
    exclude?: WhatsAppChat[];
    /**
     * Only messages whose text, or the attachment caption their line shows, contains this (case-insensitive for ASCII
     * letters); every message when empty.
     */
    grep?: string;
    /** Messages at or after this time. */
    since?: Date;
    /** Messages before this time. */
    until?: Date;
    /** The last this many messages of the range. All of them by default. */
    limit?: number;
}

/** Params of {@link WhatsAppDatabase.readMedia}. */
export interface ReadWhatsAppMediaParams {
    /** Only this chat's attachments; every chat's by default. */
    chat?: WhatsAppChat;
    /** Only attachments of this kind; every attachment, other files included, by default. */
    kind?: WhatsAppMediaKind;
    /** Attachments sent at or after this time. */
    since?: Date;
    /** Attachments sent before this time. */
    until?: Date;
    /** The last this many attachments of the range. All of them by default. */
    limit?: number;
}

/** The WhatsApp desktop app's database, open read-only. Every list is the app's state when it is read. */
export interface WhatsAppDatabase {
    /** The chats, most recent first; removed chats only with `includeRemoved`. */
    listChats(params?: ListWhatsAppChatsParams): WhatsAppChat[];
    /**
     * The one chat a query names: a name fragment (case- and accent-insensitive), a WhatsApp ID, or a phone number
     * of at least six digits. A WhatsApp ID (anything with `@`) matches only the chat with exactly that ID. A name
     * equal to the query wins over chats whose names merely contain it.
     */
    findChat(query: string): WhatsAppChatLookup;
    /** Messages in the range, oldest first: the last `limit` of them. */
    readMessages(params?: ReadWhatsAppMessagesParams): WhatsAppMessage[];
    /** Messages with an attachment, oldest first: the last `limit` of them. */
    readMedia(params?: ReadWhatsAppMediaParams): WhatsAppMessage[];
    /** Closes the database. */
    close(): void;
}

/** `ZMESSAGEDATE` counts seconds from 2001-01-01 UTC. */
const APPLE_EPOCH = 978_307_200;

/** `ZWAMESSAGE.ZMESSAGETYPE` → kind; a type not listed is `file` with a downloaded file, `other` without. */
const MESSAGE_KINDS: Readonly<Record<number, WhatsAppMessageKind>> = {
    0: 'text',
    1: 'image',
    2: 'video',
    3: 'audio',
    4: 'contact',
    5: 'location',
    6: 'system',
    8: 'document',
    14: 'deleted',
    15: 'sticker',
};

/** The message types `readMedia` lists without a kind: the named media kinds plus 11, an animated GIF. */
const MEDIA_TYPES = [1, 2, 3, 8, 11, 15] as const;

/** The message types whose line shows the media item's title as the caption; an unlisted type with a file does too. */
const CAPTIONED_TYPES = [1, 2, 3, 15] as const;

/** `ZWACHATSESSION.ZSESSIONTYPE` → kind. */
const CHAT_KINDS: Readonly<Record<number, WhatsAppChatKind>> = {
    0: 'dm',
    1: 'group',
    2: 'broadcast',
    3: 'status',
    4: 'community',
};

/**
 * Opens the WhatsApp desktop app's database on this Mac, read-only. Read-only still reads the write-ahead log, so
 * messages from the last minutes are there while the app runs (opening it `immutable` would skip them).
 *
 * `node:sqlite` is loaded here rather than imported at the top, so a CLI has silenced Node's experimental-feature
 * warning before it loads, and an older Node fails with a message saying what to upgrade.
 * @throws {WhatsAppDatabaseError} when the database is missing or cannot be read.
 */
export async function openWhatsAppDatabase(options: OpenWhatsAppDatabaseOptions = {}): Promise<WhatsAppDatabase> {
    const dir = options.dir ?? join(homedir(), 'Library/Group Containers/group.net.whatsapp.WhatsApp.shared');
    const path = join(dir, 'ChatStorage.sqlite');
    if (!existsSync(path)) {
        throw new WhatsAppDatabaseError(
            'missing',
            `No WhatsApp database at ${path} - is the WhatsApp desktop app installed and logged in?`,
        );
    }

    let Database: typeof DatabaseSync;
    try {
        ({ DatabaseSync: Database } = await import('node:sqlite'));
    } catch (error) {
        throw new WhatsAppDatabaseError(
            'unsupportedRuntime',
            `Reading WhatsApp needs node:sqlite, in Node 22.13 or newer; this is Node ${process.versions.node}.`,
            { cause: error },
        );
    }

    let db: DatabaseSync;
    try {
        db = new Database(path, { readOnly: true });
        db.prepare('SELECT 1 FROM ZWAMESSAGE LIMIT 1').get();
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new WhatsAppDatabaseError(
            'unreadable',
            `Cannot read ${path}: ${reason}. If it is 'authorization denied', grant the terminal Full Disk Access ` +
                'in System Settings → Privacy & Security.',
            { cause: error },
        );
    }

    return { listChats, findChat, readMessages, readMedia, close: () => db.close() };

    function listChats(params: ListWhatsAppChatsParams = {}): WhatsAppChat[] {
        const { query, limit, includeRemoved } = params;
        const chats = readChats(includeRemoved).filter(chat => query == null || matchesChat(chat, query));
        return limit == null ? chats : chats.slice(0, limit);
    }

    function findChat(query: string): WhatsAppChatLookup {
        const matching = readChats(false).filter(chat => matchesChat(chat, query));
        const exact = matching.filter(chat => foldText(chat.name ?? '') === foldText(query));
        const found = exact.length === 1 ? exact[0] : matching.length === 1 ? matching[0] : undefined;
        if (found) {
            return { status: 'found', chat: found };
        }

        return matching.length === 0 ? { status: 'notFound' } : { status: 'ambiguous', candidates: matching };
    }

    function readMessages(params: ReadWhatsAppMessagesParams = {}): WhatsAppMessage[] {
        const where: string[] = [];
        const values: SQLInputValue[] = [];
        if (params.grep) {
            // The caption only where the line shows it: a link preview's title or a deleted message's must not match.
            where.push(
                `(m.ZTEXT LIKE ? OR (mi.ZTITLE LIKE ? AND (m.ZMESSAGETYPE IN (${CAPTIONED_TYPES.join(', ')}) OR ` +
                    `(m.ZMESSAGETYPE NOT IN (${Object.keys(MESSAGE_KINDS).join(', ')}) AND mi.ZMEDIALOCALPATH != ''))))`,
            );
            values.push(`%${params.grep}%`, `%${params.grep}%`);
        }

        return queryMessages({ ...params, where, values });
    }

    function readMedia(params: ReadWhatsAppMediaParams = {}): WhatsAppMessage[] {
        const types = params.kind == null ? MEDIA_TYPES : messageTypesOf(params.kind);
        // Without a kind, any message with a downloaded file counts too, whatever its type.
        const orFile = params.kind == null ? ' OR mi.ZMEDIALOCALPATH IS NOT NULL' : '';
        const where = [`(m.ZMESSAGETYPE IN (${types.map(() => '?').join(', ')})${orFile})`];

        return queryMessages({ ...params, where, values: [...types] });
    }

    function readChats(includeRemoved = false): WhatsAppChat[] {
        const rows = db
            .prepare(
                `SELECT Z_PK, ZPARTNERNAME, ZCONTACTJID, ZSESSIONTYPE, ZLASTMESSAGEDATE,
                    (SELECT count(*) FROM ZWAMESSAGE m WHERE m.ZCHATSESSION = s.Z_PK) AS n
                FROM ZWACHATSESSION s ${includeRemoved ? '' : 'WHERE ZREMOVED = 0'} ORDER BY ZLASTMESSAGEDATE DESC`,
            )
            .all();

        return rows.map(row => {
            const lastMessage = readNumber(row, 'ZLASTMESSAGEDATE');
            return {
                id: readNumber(row, 'Z_PK') ?? 0,
                name: readString(row, 'ZPARTNERNAME') || null,
                jid: readString(row, 'ZCONTACTJID') ?? '',
                kind: CHAT_KINDS[readNumber(row, 'ZSESSIONTYPE') ?? -1] ?? null,
                lastMessageTime: lastMessage ? fromAppleTime(lastMessage) : null,
                messageCount: readNumber(row, 'n') ?? 0,
            };
        });
    }

    function queryMessages(params: QueryMessagesParams): WhatsAppMessage[] {
        const where = [...params.where];
        const values = [...params.values];
        if (params.chat) {
            where.push('m.ZCHATSESSION = ?');
            values.push(params.chat.id);
        }
        if (params.exclude && params.exclude.length > 0) {
            where.push(`m.ZCHATSESSION NOT IN (${params.exclude.map(() => '?').join(', ')})`);
            values.push(...params.exclude.map(chat => chat.id));
        }
        if (params.since) {
            where.push('m.ZMESSAGEDATE >= ?');
            values.push(toAppleTime(params.since));
        }
        if (params.until) {
            where.push('m.ZMESSAGEDATE < ?');
            values.push(toAppleTime(params.until));
        }

        // The newest `limit` of the range, then turned oldest first; -1 is SQLite's "no limit".
        const rows = db
            .prepare(
                `SELECT * FROM (
                    SELECT m.Z_PK, m.ZSTANZAID, m.ZMESSAGEDATE, m.ZISFROMME, m.ZMESSAGETYPE, m.ZTEXT,
                        pn.ZPUSHNAME AS pushname, s.ZPARTNERNAME AS chat, s.ZCONTACTJID AS chat_jid, s.ZSESSIONTYPE,
                        gm.ZCONTACTNAME AS member, gm.ZMEMBERJID, mi.ZMEDIALOCALPATH, mi.ZFILESIZE, mi.ZTITLE,
                        mi.ZVCARDNAME, mi.ZLATITUDE, mi.ZLONGITUDE
                    FROM ZWAMESSAGE m JOIN ZWACHATSESSION s ON s.Z_PK = m.ZCHATSESSION
                    LEFT JOIN ZWAGROUPMEMBER gm ON gm.Z_PK = m.ZGROUPMEMBER
                    LEFT JOIN ZWAPROFILEPUSHNAME pn ON pn.ZJID = gm.ZMEMBERJID
                    LEFT JOIN ZWAMEDIAITEM mi ON mi.Z_PK = m.ZMEDIAITEM
                    WHERE ${where.length > 0 ? where.join(' AND ') : '1 = 1'}
                    ORDER BY m.ZMESSAGEDATE DESC LIMIT ?
                ) ORDER BY ZMESSAGEDATE`,
            )
            .all(...values, params.limit ?? -1);

        return rows.map(row => toMessage(row));
    }

    function toMessage(row: Row): WhatsAppMessage {
        const type = readNumber(row, 'ZMESSAGETYPE') ?? 0;
        const localPath = readString(row, 'ZMEDIALOCALPATH');
        const kind = MESSAGE_KINDS[type] ?? (localPath ? 'file' : 'other');
        const text = readString(row, 'ZTEXT') ?? '';
        const fromMe = readNumber(row, 'ZISFROMME') === 1;
        const file = hasFile(kind) ? readFile({ kind, text, localPath, row }) : null;

        return {
            id: readString(row, 'ZSTANZAID') ?? String(readNumber(row, 'Z_PK')),
            time: fromAppleTime(readNumber(row, 'ZMESSAGEDATE') ?? 0),
            chat: readString(row, 'chat') || null,
            jid: readString(row, 'chat_jid') ?? '',
            fromMe,
            sender: readSender(row, fromMe),
            kind,
            text: describe({ kind, type, text, file, row }),
            file,
        };
    }

    function readFile(params: ReadFileParams): WhatsAppFile {
        const { kind, text, localPath, row } = params;
        const absolute = localPath ? join(dir, 'Message', localPath) : null;
        const downloaded = absolute && existsSync(absolute) ? absolute : null;
        // A document's ZTEXT is its original file name.
        const name = kind === 'document' && text ? text : absolute ? basename(absolute) : null;

        return { path: downloaded, size: readNumber(row, 'ZFILESIZE') ?? 0, name };
    }
}

/** What {@link openWhatsAppDatabase}'s message query is given beyond the caller's params. */
interface QueryMessagesParams {
    chat?: WhatsAppChat;
    exclude?: WhatsAppChat[];
    since?: Date;
    until?: Date;
    limit?: number;
    where: string[];
    values: SQLInputValue[];
}

/** What a message's file is read from. */
interface ReadFileParams {
    kind: WhatsAppMessageKind;
    text: string;
    localPath: string | null;
    row: Row;
}

/** What a message is described from. */
interface DescribeParams {
    kind: WhatsAppMessageKind;
    type: number;
    text: string;
    file: WhatsAppFile | null;
    row: Row;
}

type Row = Record<string, SQLOutputValue>;

/** The message as one line: its text, or a bracketed description with the caption after it. */
function describe(params: DescribeParams): string {
    const { kind, type, text, file, row } = params;
    switch (kind) {
        case 'text':
        case 'system':
        case 'other':
            return text || `[type ${type}]`;
        case 'deleted':
            return '[deleted]';
        case 'location': {
            const latitude = (readNumber(row, 'ZLATITUDE') ?? 0).toFixed(5);
            const longitude = (readNumber(row, 'ZLONGITUDE') ?? 0).toFixed(5);
            return `[location ${latitude},${longitude}] ${text}`.trimEnd();
        }
        case 'contact':
            return `[contact ${readString(row, 'ZVCARDNAME') ?? ''}]`.replace(' ]', ']');
        case 'image':
        case 'video':
        case 'audio':
        case 'document':
        case 'sticker':
        case 'file': {
            const where = file?.path ?? 'not downloaded';
            // A document's text is its file name, shown inside the brackets; anything else's is its caption.
            const label = kind === 'document' ? text : '';
            const caption = kind === 'document' ? '' : readString(row, 'ZTITLE') || text;
            return `[${kind} ${label} ${where}] ${caption}`.replaceAll('  ', ' ').replaceAll('[ ', '[').trimEnd();
        }
        default:
            return assertNever(kind);
    }
}

/** The sender's name: `me`, the contact for a one-to-one chat, the member's name in a group. */
function readSender(row: Row, fromMe: boolean): string {
    if (fromMe) {
        return 'me';
    }
    if (readNumber(row, 'ZSESSIONTYPE') === 0) {
        return readString(row, 'chat') || '?';
    }

    // ZWAMESSAGE.ZPUSHNAME is an opaque blob, not a name; the profile table holds the real push names.
    return (readString(row, 'member') || readString(row, 'pushname') || readString(row, 'ZMEMBERJID') || '?').trim();
}

/** Whether a query names the chat; see {@link WhatsAppDatabase.findChat}. */
function matchesChat(chat: WhatsAppChat, query: string): boolean {
    // A JID names one chat: never another whose JID starts with the same digits, such as an old-style group
    // (`<creator phone>-<timestamp>@g.us`) that person created, when the chat itself is gone.
    if (query.includes('@')) {
        return query === chat.jid;
    }

    const digits = query.replaceAll(/\D/g, '');
    return foldText(chat.name ?? '').includes(foldText(query)) || (digits.length >= 6 && chat.jid.startsWith(digits));
}

function hasFile(kind: WhatsAppMessageKind): boolean {
    switch (kind) {
        case 'image':
        case 'video':
        case 'audio':
        case 'document':
        case 'sticker':
        case 'file':
            return true;
        default:
            return false;
    }
}

function messageTypesOf(kind: WhatsAppMediaKind): number[] {
    const types: number[] = [];
    for (const [type, messageKind] of Object.entries(MESSAGE_KINDS)) {
        if (messageKind === kind) {
            types.push(Number(type));
        }
    }

    return types;
}

function toAppleTime(date: Date): number {
    return date.getTime() / 1000 - APPLE_EPOCH;
}

function fromAppleTime(seconds: number): Date {
    return new Date((seconds + APPLE_EPOCH) * 1000);
}

function readString(row: Row, column: string): string | null {
    const value = row[column];
    return typeof value === 'string' ? value : null;
}

function readNumber(row: Row, column: string): number | null {
    const value = row[column];
    return typeof value === 'number' ? value : typeof value === 'bigint' ? Number(value) : null;
}
