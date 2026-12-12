import { setTimeout as sleep } from 'node:timers/promises';

import type { GmailClientShape } from '@nzyme/gmail-cli/defineGmailClient.js';
import { findLabel } from '@nzyme/gmail-cli/utils/findLabel.js';
import { getHeader } from '@nzyme/gmail-cli/utils/getHeader.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { defineInterface } from '@nzyme/ioc/Interface.js';
import { filterNotNull } from '@nzyme/utils/array/filterNotNull.js';
import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { LedgerCursors } from '../../LedgerCursors.js';
import { LedgerItems } from '../../LedgerItems.js';
import type { NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { shortenTitle } from '../../utils/shortenTitle.js';

/** Options of {@link defineGmailLedgerSource}. */
export interface GmailLedgerSourceOptions {
    /** The source's name; `gmail` by default. Two mailboxes need two names, each keeps its own `historyId`. */
    name?: string;
    /** The person's Gmail: a client from `defineGmailClient` of `@nzyme/gmail-cli`, with the sign-in it uses. */
    gmail: Injectable<GmailClientShape>;
    /** Which signed-in account, as `gmail --account` takes it; unset picks the only usable one. */
    account?: string;
    /** A label whose mail the first sync takes in as `handled` (processed and told); unset, all mail comes in new. */
    handledLabel?: string;
    /** An item's link from its thread id; Gmail's web link of the first signed-in account by default. */
    link?: (threadId: string) => string;
}

/** One message as the sync reads it: what finds it and the labels that say whether it reached the person. */
interface MailMessage {
    id: string;
    threadId: string;
    labelIds: string[];
    /** When Gmail received it, in epoch milliseconds. */
    receivedAt: number;
    /** The `From` header as written: `Anna Kowalska <anna@example.com>`. */
    from: string;
    subject: string;
}

/** How the Gmail source paces its calls; see {@link GmailLedgerPace}. */
export interface GmailLedgerPacing {
    /** The least time between two calls. */
    callIntervalMs: number;
    /** How long a call that ran into the per-minute quota waits before it is sent again. */
    quotaWaitMs: number;
}

/**
 * The pace of the Gmail source's calls. Gmail allows 6,000 quota units a minute per user, and reading a message's
 * metadata costs 20, the most of the calls a sync makes: 4 calls a second use at most 4,800. A test on a fake mailbox,
 * which has no quota, binds its own: `container.set(GmailLedgerPace, { callIntervalMs: 0, quotaWaitMs: 0 })`.
 */
export const GmailLedgerPace = defineInterface<GmailLedgerPacing>({
    name: 'GmailLedgerPace',
    default: () => ({ callIntervalMs: 250, quotaWaitMs: 60_000 }),
});

const HISTORY_ID_KEY = 'historyId';
/** How many times a call that ran into the per-minute quota is sent again. */
const QUOTA_RETRIES = 5;
/** Messages read and stored together: a long first import that stops keeps what it stored, and goes on from there. */
const BATCH_SIZE = 500;
/** Labels of what never reached the person as mail. */
const NOT_RECEIVED_LABELS = immutable(new Set(['DRAFT', 'SPAM', 'TRASH', 'CHAT']));

/**
 * A Gmail mailbox as a ledger source: every message that reached the person, one item per message, its thread the
 * place, counted whole in `status`. A new message in an old thread is a new item. Read-only.
 *
 * Goes on from the `historyId` the last sync stored, stored only once everything since is in the ledger; with none
 * stored, or when Gmail no longer keeps history that far back, lists the whole mailbox, archived mail included. Spam,
 * trash and drafts are left out, and so is the person's own sent mail unless it reached their inbox (a mail to
 * themselves): it is context for the thread, not news. At the first sync, a message carrying `handledLabel` goes in
 * processed and told, `handled`: it was dealt with before the ledger existed.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailLedgerSource(options: GmailLedgerSourceOptions): LedgerSource {
    const source = options.name ?? 'gmail';
    return defineLedgerSource({
        name: source,
        countedWhole: true,
        deps: { gmail: options.gmail, items: LedgerItems, cursors: LedgerCursors, pace: GmailLedgerPace },
        setup({ gmail, items, cursors, pace }): LedgerSourceShape {
            return { sync };

            async function sync(now: Date): Promise<LedgerSyncReport> {
                const client = await gmail.authorize(options.account);
                // A server error is retried a few times with backoff by the API client.
                const call = { ...client.call, retryConfig: { retry: 5, statusCodesToRetry: [[500, 599]] } };
                let nextCallAt = 0;
                const synced = await syncMailbox();
                return {
                    lines: [
                        `${synced.added} new items of ${synced.read} messages read` +
                            (synced.full ? ' (the whole mailbox listed)' : ''),
                    ],
                };

                async function syncMailbox() {
                    const storedHistoryId = cursors.read(source, HISTORY_ID_KEY);
                    const changes = storedHistoryId == null ? null : await readHistory(storedHistoryId);
                    if (changes) {
                        const added = await storeMessages(changes.messageIds, null);
                        cursors.write({ source, key: HISTORY_ID_KEY, value: changes.historyId, at: now });
                        return { read: changes.messageIds.length, added, full: false };
                    }

                    // Read before listing: whatever arrives while the listing runs comes again in the next sync's history.
                    const historyId = await currentHistoryId();
                    const handledLabel = options.handledLabel;
                    const doneLabel =
                        storedHistoryId == null && handledLabel != null
                            ? findLabel(await listLabels(), handledLabel)
                            : undefined;

                    const sentOnly = new Set(await listAllIds('in:sent -in:inbox'));
                    const ids = (await listAllIds('-in:drafts -in:chats')).filter(id => !sentOnly.has(id));
                    const added = await storeMessages(ids, doneLabel?.id ?? null);
                    cursors.write({ source, key: HISTORY_ID_KEY, value: historyId, at: now });
                    return { read: ids.length, added, full: true };
                }

                /**
                 * Reads and stores the messages not stored yet, a batch at a time. Returns how many were new. The reads of
                 * a batch are asked for together and sent at the pace Gmail's quota allows; once one fails, those not sent
                 * yet never are.
                 */
                async function storeMessages(messageIds: string[], doneLabelId: string | null): Promise<number> {
                    let inserted = 0;
                    for (const batch of splitIntoChunks(messageIds, BATCH_SIZE)) {
                        const stored = items.findStoredSourceIds(source, batch);
                        const failed = new AbortController();
                        const messages = await Promise.all(
                            batch
                                .filter(id => !stored.has(id))
                                .map(async id => {
                                    try {
                                        return await getMessage(id, failed.signal);
                                    } catch (error) {
                                        failed.abort(error);
                                        throw error;
                                    }
                                }),
                        );
                        inserted += items.insert(
                            messages.flatMap(message =>
                                message && reachedPerson(message) ? [toItem(message, doneLabelId)] : [],
                            ),
                        );
                    }
                    return inserted;
                }

                function toItem(message: MailMessage, doneLabelId: string | null): NewLedgerItem {
                    const subject = message.subject.trim() || '(no subject)';
                    const handled = doneLabelId != null && message.labelIds.includes(doneLabelId);
                    return {
                        source,
                        sourceId: message.id,
                        place: message.threadId,
                        placeName: subject,
                        author: senderName(message.from),
                        title: shortenTitle(subject),
                        link: options.link
                            ? options.link(message.threadId)
                            : `https://mail.google.com/mail/u/0/#all/${message.threadId}`,
                        happenedAt: new Date(message.receivedAt),
                        syncedAt: now,
                        ...(handled ? { processedAt: now, outcome: 'handled', toldAt: now } : {}),
                    };
                }

                /** Every change since the history id, or `null` when Gmail no longer keeps history that far back. */
                async function readHistory(startHistoryId: string) {
                    const messageIds = new Set<string>();
                    let historyId: string;
                    let pageToken: string | undefined;
                    do {
                        const page = await listHistory(startHistoryId, pageToken);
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

                /**
                 * One page of what changed since `startHistoryId`: the messages added, and those taken out of spam or the
                 * trash. `null` when Gmail no longer keeps history that far back.
                 */
                async function listHistory(startHistoryId: string, pageToken: string | undefined) {
                    try {
                        const { data } = await paced(() =>
                            client.gmail.users.history.list(
                                {
                                    userId: 'me',
                                    startHistoryId,
                                    historyTypes: ['messageAdded', 'labelRemoved'],
                                    maxResults: 500,
                                    pageToken,
                                },
                                call,
                            ),
                        );
                        const messageIds = (data.history ?? []).flatMap(record => [
                            ...(record.messagesAdded ?? []).map(entry => entry.message?.id),
                            // Taken out of spam or the trash: it may reach the person only now.
                            ...(record.labelsRemoved ?? [])
                                .filter(removed =>
                                    removed.labelIds?.some(label => label === 'SPAM' || label === 'TRASH'),
                                )
                                .map(removed => removed.message?.id),
                        ]);
                        assert(data.historyId, 'Gmail history came without a history id');
                        return {
                            messageIds: filterNotNull(messageIds),
                            historyId: data.historyId,
                            next: data.nextPageToken ?? undefined,
                        };
                    } catch (error) {
                        // Gmail answers 404 for a history id older than the history it keeps (about a week).
                        if (isNotFound(error)) {
                            return null;
                        }
                        throw error;
                    }
                }

                /** The mailbox's history id now: where a sync that has read everything goes on from. */
                async function currentHistoryId() {
                    const { data } = await paced(() => client.gmail.users.getProfile({ userId: 'me' }, call));
                    assert(data.historyId, 'The Gmail profile has no history id');
                    return data.historyId;
                }

                /** The ids of every message a Gmail search finds, spam and trash left out. */
                async function listAllIds(query: string): Promise<string[]> {
                    const ids: string[] = [];
                    let pageToken: string | undefined;
                    do {
                        const page = await listMessageIds(query, pageToken);
                        ids.push(...page.ids);
                        pageToken = page.next;
                    } while (pageToken);
                    return ids;
                }

                /** One page of the ids of the messages a Gmail search finds. */
                async function listMessageIds(query: string, pageToken: string | undefined) {
                    const { data } = await paced(() =>
                        client.gmail.users.messages.list({ userId: 'me', q: query, maxResults: 500, pageToken }, call),
                    );
                    return {
                        ids: (data.messages ?? []).flatMap(message => (message.id ? [message.id] : [])),
                        next: data.nextPageToken ?? undefined,
                    };
                }

                /** `null` when the message is gone. */
                async function getMessage(id: string, signal: AbortSignal): Promise<MailMessage | null> {
                    try {
                        const { data } = await paced(
                            () =>
                                client.gmail.users.messages.get(
                                    { userId: 'me', id, format: 'metadata', metadataHeaders: ['From', 'Subject'] },
                                    call,
                                ),
                            signal,
                        );
                        assert(data.threadId, 'A Gmail message came without its thread');
                        return {
                            id,
                            threadId: data.threadId,
                            labelIds: data.labelIds ?? [],
                            receivedAt: Number(data.internalDate),
                            from: getHeader(data.payload?.headers, 'From'),
                            subject: getHeader(data.payload?.headers, 'Subject'),
                        };
                    } catch (error) {
                        if (isNotFound(error)) {
                            return null;
                        }
                        throw error;
                    }
                }

                async function listLabels() {
                    const { data } = await paced(() => client.gmail.users.labels.list({ userId: 'me' }, call));
                    return data.labels ?? [];
                }

                /**
                 * Sends a call no sooner than the pace allows, and again after a wait when it ran into Gmail's per-minute
                 * quota. Once `signal` is aborted, a call not sent yet rejects without being sent, and stops waiting.
                 */
                async function paced<T>(send: () => Promise<T>, signal?: AbortSignal): Promise<T> {
                    for (let attempt = 0; ; attempt++) {
                        const time = Date.now();
                        const at = Math.max(time, nextCallAt);
                        nextCallAt = at + pace.callIntervalMs;
                        await sleep(at - time, undefined, { signal });
                        try {
                            return await send();
                        } catch (error) {
                            if (attempt >= QUOTA_RETRIES || !isQuotaExceeded(error)) {
                                throw error;
                            }
                            await sleep(pace.quotaWaitMs, undefined, { signal });
                        }
                    }
                }
            }
        },
    });
}

/** Whether the message came to the person: not a draft, spam or trash, and not their own sent mail alone. */
function reachedPerson(message: MailMessage): boolean {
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

/** Gmail's per-minute quota: 429, or 403 naming a rate limit or the quota, as it answers both. */
function isQuotaExceeded(error: unknown): boolean {
    if (!(error instanceof Error && 'status' in error)) {
        return false;
    }
    return error.status === 429 || (error.status === 403 && /quota|rate limit/i.test(error.message));
}

/** Whether the error is a 404 from the Gmail API: what was asked for is not there (any more). */
function isNotFound(error: unknown): boolean {
    return error instanceof Error && 'status' in error && error.status === 404;
}
