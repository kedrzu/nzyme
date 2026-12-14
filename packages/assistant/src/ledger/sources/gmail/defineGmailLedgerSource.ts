import type { GmailClientShape } from '@nzyme/gmail-cli/defineGmailClient.js';
import { findLabel } from '@nzyme/gmail-cli/utils/findLabel.js';
import { getHeader } from '@nzyme/gmail-cli/utils/getHeader.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { filterNotNull } from '@nzyme/utils/array/filterNotNull.js';
import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';
import { waitFor } from '@nzyme/utils/waitFor.js';

import { LedgerCursors } from '../../LedgerCursors.js';
import { LedgerItems } from '../../LedgerItems.js';
import type { LedgerOutcome, NewLedgerItem } from '../../ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from '../../LedgerSource.js';
import { defineLedgerSource } from '../../LedgerSource.js';
import { shortenTitle } from '../../utils/shortenTitle.js';

/** Options of {@link defineGmailLedgerSource}. */
export interface GmailLedgerSourceOptions {
    /** The person's Gmail: a client from `defineGmailClient` of `@nzyme/gmail-cli`, with the sign-in it uses. */
    gmail: Injectable<GmailClientShape>;
    /** Which signed-in account, as `gmail --account` takes it; unset picks the only usable one. */
    account?: string;
    /** A label whose mail the first sync takes in as `handled` (processed and told); unset, all mail comes in new. */
    handledLabel?: string;
    /**
     * A label the person's Gmail filters put on mail the agent need not read (accepted newsletters, notifications).
     * Every sync takes such mail in as `filtered`, processed and told, and marks so the items still new of messages
     * that carry it now, so a label put on later counts too; items already processed keep their outcome. Matched by
     * name like `handledLabel`; when the mailbox has no such label, nothing is filtered.
     */
    skipLabel?: string;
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

const SOURCE = 'gmail';
const HISTORY_ID_KEY = 'historyId';
/** How many times a call that ran into the per-minute quota is sent again. */
const QUOTA_RETRIES = 5;
/**
 * The least time between two calls. Gmail allows 6,000 quota units a minute per user, and reading a message's metadata
 * costs 20, the most of the calls a sync makes: 4 calls a second use at most 4,800.
 */
const CALL_INTERVAL_MS = 250;
/** How long a call that ran into the per-minute quota waits before it is sent again. */
const QUOTA_WAIT_MS = 60_000;
/** Messages read and stored together: a long first import that stops keeps what it stored, and goes on from there. */
const BATCH_SIZE = 500;
/** Labels of what never reached the person as mail. */
const NOT_RECEIVED_LABELS = immutable(new Set(['DRAFT', 'SPAM', 'TRASH', 'CHAT']));

/**
 * A Gmail mailbox as the ledger source `gmail`: every message that reached the person, one item per message, its
 * thread the place, counted whole in `status`. A new message in an old thread is a new item. Read-only.
 *
 * Goes on from the `historyId` the last sync stored, stored only once everything since is in the ledger; with none
 * stored, or when Gmail no longer keeps history that far back, lists the whole mailbox, archived mail included. Spam,
 * trash and drafts are left out, and so is the person's own sent mail unless it reached their inbox (a mail to
 * themselves): it is context for the thread, not news. At the first sync, a message carrying `handledLabel` goes in
 * processed and told, `handled`: it was dealt with before the ledger existed. At every sync, a message carrying
 * `skipLabel` goes in processed and told, `filtered`, and so do the items still new of the messages carrying it now.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailLedgerSource(options: GmailLedgerSourceOptions): LedgerSource {
    return defineLedgerSource({
        name: SOURCE,
        countedWhole: true,
        deps: { gmail: options.gmail, items: LedgerItems, cursors: LedgerCursors },
        setup({ gmail, items, cursors }): LedgerSourceShape {
            return { sync };

            async function sync(now: Date): Promise<LedgerSyncReport> {
                const client = await gmail.authorize(options.account);
                // A server error is retried a few times with backoff by the API client.
                const call = { ...client.call, retryConfig: { retry: 5, statusCodesToRetry: [[500, 599]] } };
                let nextCallAt = 0;
                const storedHistoryId = cursors.read(SOURCE, HISTORY_ID_KEY);
                const { handledLabel, skipLabel } = options;
                const needsLabels = skipLabel != null || (storedHistoryId == null && handledLabel != null);
                const labels = needsLabels ? await listLabels() : [];
                const labelId = (name: string | undefined) =>
                    name == null ? null : (findLabel(labels, name)?.id ?? null);
                const labelIds: ProcessedLabelIds = {
                    // Only the first sync: after it, the ledger is the record.
                    done: storedHistoryId == null ? labelId(handledLabel) : null,
                    skip: labelId(skipLabel),
                };

                const synced = await syncMailbox();
                const lines = [
                    `${synced.added} new items of ${synced.read} messages read` +
                        (synced.full ? ' (the whole mailbox listed)' : ''),
                ];
                if (skipLabel != null) {
                    lines.push(
                        labelIds.skip == null
                            ? `No label "${skipLabel}" in the mailbox: nothing filtered`
                            : `${synced.filtered + (await filterLabelled(labelIds.skip))} items filtered by "${skipLabel}"`,
                    );
                }
                return { lines };

                async function syncMailbox() {
                    const changes = storedHistoryId == null ? null : await readHistory(storedHistoryId);
                    if (changes) {
                        const stored = await storeMessages(changes.messageIds);
                        cursors.write({ source: SOURCE, key: HISTORY_ID_KEY, value: changes.historyId, at: now });
                        return { read: changes.messageIds.length, ...stored, full: false };
                    }

                    // Read before listing: whatever arrives while the listing runs comes again in the next sync's history.
                    const historyId = await currentHistoryId();
                    const sentOnly = new Set(await listAllIds({ q: 'in:sent -in:inbox' }));
                    const ids = (await listAllIds({ q: '-in:drafts -in:chats' })).filter(id => !sentOnly.has(id));
                    const stored = await storeMessages(ids);
                    cursors.write({ source: SOURCE, key: HISTORY_ID_KEY, value: historyId, at: now });
                    return { read: ids.length, ...stored, full: true };
                }

                /**
                 * Marks `filtered` the items still new of every message carrying the skip label now: the backlog from before
                 * the label was set, and mail labelled after it came in. Lists ids only, which costs little. Returns how
                 * many were marked.
                 */
                async function filterLabelled(skipLabelId: string): Promise<number> {
                    const ids = await listAllIds({ labelIds: [skipLabelId] });
                    return items.markNewSourceItemsProcessed(SOURCE, ids, {
                        outcome: 'filtered',
                        outcomeLink: null,
                        told: true,
                        at: now,
                    });
                }

                /**
                 * Reads and stores the messages not stored yet, a batch at a time. Returns how many were new, and how many of
                 * them went in `filtered`. The messages are read one after another at the pace Gmail's quota allows, so a
                 * read that fails is the last call sent: the batch it was in is not stored, those before it are.
                 */
                async function storeMessages(messageIds: string[]) {
                    let added = 0;
                    let filtered = 0;
                    for (const batch of splitIntoChunks(messageIds, BATCH_SIZE)) {
                        const stored = items.findStoredSourceIds(SOURCE, batch);
                        const newItems: NewLedgerItem[] = [];
                        for (const id of batch) {
                            if (stored.has(id)) {
                                continue;
                            }
                            const message = await getMessage(id);
                            if (message && reachedPerson(message)) {
                                newItems.push(toItem(message));
                            }
                        }
                        added += items.insert(newItems);
                        filtered += newItems.filter(item => item.outcome === 'filtered').length;
                    }
                    return { added, filtered };
                }

                function toItem(message: MailMessage): NewLedgerItem {
                    const subject = message.subject.trim() || '(no subject)';
                    const outcome = processedOutcome(message.labelIds, labelIds);
                    return {
                        source: SOURCE,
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
                        ...(outcome ? { processedAt: now, outcome, toldAt: now } : {}),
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

                /** The ids of every message a Gmail search or a label finds, spam and trash left out. */
                async function listAllIds(search: MessageSearch): Promise<string[]> {
                    const ids: string[] = [];
                    let pageToken: string | undefined;
                    do {
                        const page = await listMessageIds(search, pageToken);
                        ids.push(...page.ids);
                        pageToken = page.next;
                    } while (pageToken);
                    return ids;
                }

                /** One page of the ids of the messages a Gmail search or a label finds. */
                async function listMessageIds(search: MessageSearch, pageToken: string | undefined) {
                    const { data } = await paced(() =>
                        client.gmail.users.messages.list({ userId: 'me', ...search, maxResults: 500, pageToken }, call),
                    );
                    return {
                        ids: (data.messages ?? []).flatMap(message => (message.id ? [message.id] : [])),
                        next: data.nextPageToken ?? undefined,
                    };
                }

                /** `null` when the message is gone. */
                async function getMessage(id: string): Promise<MailMessage | null> {
                    try {
                        const { data } = await paced(() =>
                            client.gmail.users.messages.get(
                                { userId: 'me', id, format: 'metadata', metadataHeaders: ['From', 'Subject'] },
                                call,
                            ),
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
                 * Sends a call no sooner than {@link CALL_INTERVAL_MS} after the last one, and again after a wait when it
                 * ran into Gmail's per-minute quota.
                 */
                async function paced<T>(send: () => Promise<T>): Promise<T> {
                    for (let attempt = 0; ; attempt++) {
                        const time = Date.now();
                        const at = Math.max(time, nextCallAt);
                        nextCallAt = at + CALL_INTERVAL_MS;
                        await waitFor(at - time);
                        try {
                            return await send();
                        } catch (error) {
                            if (attempt >= QUOTA_RETRIES || !isQuotaExceeded(error)) {
                                throw error;
                            }
                            await waitFor(QUOTA_WAIT_MS);
                        }
                    }
                }
            }
        },
    });
}

/** What finds messages: a Gmail search, or the ids of labels they all carry. */
interface MessageSearch {
    q?: string;
    labelIds?: string[];
}

/** The ids of the labels that make a message go in processed; `null` when not asked for or not in the mailbox. */
interface ProcessedLabelIds {
    /** `handledLabel`'s, at the first sync only. */
    done: string | null;
    skip: string | null;
}

/**
 * The outcome a message goes in with, processed and told: `handled` for the handled label, which tells more of what
 * became of it, else `filtered` for the skip label; `null` when it goes in new.
 */
function processedOutcome(messageLabelIds: string[], labelIds: ProcessedLabelIds): LedgerOutcome | null {
    if (labelIds.done != null && messageLabelIds.includes(labelIds.done)) {
        return 'handled';
    }
    if (labelIds.skip != null && messageLabelIds.includes(labelIds.skip)) {
        return 'filtered';
    }
    return null;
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
