import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { immutable } from '@nzyme/utils/immutable.js';

import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerDb } from '../../openLedgerDatabase.js';
import { findStoredSourceIds } from '../../store/findStoredSourceIds.js';
import { insertLedgerItems } from '../../store/insertLedgerItems.js';
import { readSyncState } from '../../store/readSyncState.js';
import { writeSyncState } from '../../store/writeSyncState.js';
import { shortenTitle } from '../../utils/shortenTitle.js';

/** One message as the sync reads it: what finds it and the labels that say whether it reached the person. */
export interface GmailSyncMessage {
    id: string;
    threadId: string;
    labelIds: string[];
    /** When Gmail received it, in epoch milliseconds. */
    receivedAt: number;
    /** The `From` header as written: `Anna Kowalska <anna@openloop.com>`. */
    from: string;
    subject: string;
}

/** The read-only Gmail calls the sync makes — narrow enough for a test to pass a plain fake. */
export interface GmailSyncApi {
    /** The mailbox's history id now: where a sync that has read everything goes on from. */
    currentHistoryId(): Promise<string>;
    /** One page of the ids of the messages a Gmail search finds, spam and trash left out. */
    listMessageIds(query: string, pageToken: string | undefined): Promise<{ ids: string[]; next: string | undefined }>;
    /**
     * One page of what changed since `startHistoryId`: the messages added, and those taken out of spam or the trash.
     * `null` when Gmail no longer keeps history that far back.
     */
    listHistory(
        startHistoryId: string,
        pageToken: string | undefined,
    ): Promise<{ messageIds: string[]; historyId: string; next: string | undefined } | null>;
    /** `null` when the message is gone. */
    getMessage(id: string): Promise<GmailSyncMessage | null>;
    listLabels(): Promise<{ id: string; name: string }[]>;
}

/** Options of {@link syncGmail}. */
export interface GmailSyncOptions {
    /** The source's name: its items' `source` and the key of its `historyId`. */
    source: string;
    now: Date;
    /**
     * A label whose mail the first sync takes in as processed and told, `handled`: work done before the ledger
     * existed. Unset: everything goes in new.
     */
    handledLabel?: string;
    /** The link of an item, from its thread id; Gmail's web link of the first signed-in account by default. */
    link?: (threadId: string) => string;
}

export interface GmailSyncResult {
    /** Messages read: everything at a full listing, what changed since the last sync otherwise. */
    read: number;
    added: number;
    /** Whether the whole mailbox was listed: at the first sync, or when Gmail's history no longer reached back. */
    full: boolean;
}

const HISTORY_ID_KEY = 'historyId';
/** Messages read and stored together: a long first import that stops keeps what it stored, and goes on from there. */
const BATCH_SIZE = 500;
/** Labels of what never reached the person as mail. */
const NOT_RECEIVED_LABELS = immutable(new Set(['DRAFT', 'SPAM', 'TRASH', 'CHAT']));

/**
 * Brings every message that reached the person into the ledger, one item per message, its thread the place: a new
 * message in an old thread is a new item. Goes on from the `historyId` the last sync stored, stored only once
 * everything since is in the ledger; with none stored, or when Gmail no longer keeps history that far back, lists the
 * whole mailbox, archived mail included. Spam, trash and drafts are left out, and so is the person's own sent
 * mail unless it reached their inbox (a mail to themselves): it is context for the thread, not news.
 *
 * At the first sync, a message carrying `handledLabel` goes in processed and told, `handled`: it was dealt with
 * before the ledger existed. Everything else goes in new.
 */
export async function syncGmail(api: GmailSyncApi, db: LedgerDb, options: GmailSyncOptions): Promise<GmailSyncResult> {
    const storedHistoryId = readSyncState(db, options.source, HISTORY_ID_KEY);
    const firstSync = storedHistoryId == null;

    const changes = storedHistoryId == null ? null : await readHistory(api, storedHistoryId);
    if (changes) {
        const added = await storeMessages(changes.messageIds, null);
        writeSyncState(db, options.source, HISTORY_ID_KEY, changes.historyId, options.now);
        return { read: changes.messageIds.length, added, full: false };
    }

    // Read before listing: whatever arrives while the listing runs comes again in the next sync's history.
    const historyId = await api.currentHistoryId();
    const handledLabel = options.handledLabel;
    const doneLabel =
        firstSync && handledLabel != null
            ? (await api.listLabels()).find(label => label.name === handledLabel)
            : undefined;

    const sentOnly = new Set(await listAllIds(api, 'in:sent -in:inbox'));
    const ids = (await listAllIds(api, '-in:drafts -in:chats')).filter(id => !sentOnly.has(id));
    const added = await storeMessages(ids, doneLabel?.id ?? null);
    writeSyncState(db, options.source, HISTORY_ID_KEY, historyId, options.now);
    return { read: ids.length, added, full: true };

    /**
     * Reads and stores the messages not stored yet, a batch at a time. Returns how many were new. The reads of a
     * batch are asked for together; the API sends them at the pace Gmail's quota allows.
     */
    async function storeMessages(messageIds: string[], doneLabelId: string | null): Promise<number> {
        let inserted = 0;
        for (const batch of splitIntoChunks(messageIds, BATCH_SIZE)) {
            const stored = findStoredSourceIds(db, options.source, batch);
            const messages = await Promise.all(batch.filter(id => !stored.has(id)).map(id => api.getMessage(id)));
            const items = messages.flatMap(message =>
                message && reachedPerson(message) ? [toItem(message, doneLabelId)] : [],
            );
            inserted += insertLedgerItems(db, items);
        }
        return inserted;
    }

    function toItem(message: GmailSyncMessage, doneLabelId: string | null): NewLedgerItem {
        const subject = message.subject.trim() || '(no subject)';
        const handled = doneLabelId != null && message.labelIds.includes(doneLabelId);
        return {
            source: options.source,
            sourceId: message.id,
            place: message.threadId,
            placeName: subject,
            author: senderName(message.from),
            title: shortenTitle(subject),
            link: options.link
                ? options.link(message.threadId)
                : `https://mail.google.com/mail/u/0/#all/${message.threadId}`,
            happenedAt: new Date(message.receivedAt),
            syncedAt: options.now,
            ...(handled ? { processedAt: options.now, outcome: 'handled', toldAt: options.now } : {}),
        };
    }
}

/** Every change since the history id, or `null` when Gmail no longer keeps history that far back. */
async function readHistory(
    api: GmailSyncApi,
    startHistoryId: string,
): Promise<{ messageIds: string[]; historyId: string } | null> {
    const messageIds = new Set<string>();
    let historyId: string;
    let pageToken: string | undefined;
    do {
        const page = await api.listHistory(startHistoryId, pageToken);
        if (!page) {
            return null;
        }
        for (const id of page.messageIds) {
            messageIds.add(id);
        }
        historyId = page.historyId;
        pageToken = page.next;
    } while (pageToken);
    return { messageIds: [...messageIds], historyId };
}

async function listAllIds(api: GmailSyncApi, query: string): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
        const page = await api.listMessageIds(query, pageToken);
        ids.push(...page.ids);
        pageToken = page.next;
    } while (pageToken);
    return ids;
}

/** Whether the message came to the person: not a draft, spam or trash, and not their own sent mail alone. */
function reachedPerson(message: GmailSyncMessage): boolean {
    const labels = new Set(message.labelIds);
    if ([...labels].some(label => NOT_RECEIVED_LABELS.has(label))) {
        return false;
    }
    return !labels.has('SENT') || labels.has('INBOX');
}

/** The sender's name as written in `From`, or their address when it has none. */
function senderName(from: string): string | null {
    const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
    if (match) {
        return match[1] || match[2] || null;
    }
    return from.trim() || null;
}
