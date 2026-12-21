import type { GmailClientShape } from '@nzyme/gmail-cli/defineGmailClient.js';
import type { GmailMessageSummary } from '@nzyme/gmail-cli/GmailMessageSummary.js';
import { GMAIL_MESSAGE_SUMMARY_HEADERS, toGmailMessageSummary } from '@nzyme/gmail-cli/GmailMessageSummary.js';
import { findLabel } from '@nzyme/gmail-cli/utils/findLabel.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { filterNotNull } from '@nzyme/utils/array/filterNotNull.js';
import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { assert } from '@nzyme/utils/assert.js';
import { errorStatus } from '@nzyme/utils/errorStatus.js';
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
     * Whether a message is mail the agent need not read (an accepted newsletter, a tool's notification), judged by its
     * metadata alone. Asked of every message a sync reads; `true` takes it in processed and told, `filtered`, so it
     * stays in the ledger but never lists as new or untold. `ledger refilter gmail` asks it again of the items still
     * new, after it changed.
     */
    skip?: (message: GmailMessageSummary) => boolean | Promise<boolean>;
    /** An item's link from its thread id; Gmail's web link of the first signed-in account by default. */
    link?: (threadId: string) => string;
}

/** One message as the sync reads it: its summary, and the label ids that say whether it reached the person. */
interface MailMessage {
    summary: GmailMessageSummary;
    labelIds: string[];
}

/** The name of the Gmail source, as its items carry it. */
export const GMAIL_LEDGER_SOURCE = 'gmail';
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
 * processed and told, `handled`: it was dealt with before the ledger existed. Otherwise a message `skip` is true for
 * goes in processed and told, `filtered`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailLedgerSource(options: GmailLedgerSourceOptions): LedgerSource {
    return defineLedgerSource({
        name: GMAIL_LEDGER_SOURCE,
        countedWhole: true,
        refilters: options.skip != null,
        deps: { gmail: options.gmail, items: LedgerItems, cursors: LedgerCursors },
        setup({ gmail, items, cursors }): LedgerSourceShape {
            const skip = options.skip;
            return skip ? { sync, refilter: now => refilter(now, skip) } : { sync };

            async function sync(now: Date): Promise<LedgerSyncReport> {
                const mailbox = await openMailbox();
                const storedHistoryId = cursors.read(GMAIL_LEDGER_SOURCE, HISTORY_ID_KEY);
                const handledLabel = options.handledLabel;
                // One labels.list a sync: label names for `skip`, and the handled label at the first sync.
                const firstHandled = storedHistoryId == null && handledLabel != null;
                const labels = skip != null || firstHandled ? await mailbox.listLabels() : [];
                const labelNames = namesById(labels);
                const doneLabelId = firstHandled ? (findLabel(labels, handledLabel)?.id ?? null) : null;

                const synced = await syncMailbox();
                const lines = [
                    `${synced.added} new items of ${synced.read} messages read` +
                        (synced.full ? ' (the whole mailbox listed)' : ''),
                ];
                if (skip) {
                    lines.push(`${synced.filtered} of them filtered`);
                }
                return { lines };

                async function syncMailbox() {
                    const changes = storedHistoryId == null ? null : await mailbox.readHistory(storedHistoryId);
                    if (changes) {
                        const stored = await storeMessages(changes.messageIds);
                        cursors.write({
                            source: GMAIL_LEDGER_SOURCE,
                            key: HISTORY_ID_KEY,
                            value: changes.historyId,
                            at: now,
                        });
                        return { read: changes.messageIds.length, ...stored, full: false };
                    }

                    // Read before listing: whatever arrives while the listing runs comes again in the next sync's history.
                    const historyId = await mailbox.currentHistoryId();
                    const sentOnly = new Set(await mailbox.listAllIds('in:sent -in:inbox'));
                    const ids = (await mailbox.listAllIds('-in:drafts -in:chats')).filter(id => !sentOnly.has(id));
                    const stored = await storeMessages(ids);
                    cursors.write({ source: GMAIL_LEDGER_SOURCE, key: HISTORY_ID_KEY, value: historyId, at: now });
                    return { read: ids.length, ...stored, full: true };
                }

                /**
                 * Reads and stores the messages not stored yet, a batch at a time. Returns how many were new, and how many of
                 * them went in `filtered`. The messages are read one after another at the pace Gmail's quota allows, so a read that fails is the last call sent:
                 * the batch it was in is not stored, those before it are.
                 */
                async function storeMessages(messageIds: string[]) {
                    let added = 0;
                    let filtered = 0;
                    for (const batch of splitIntoChunks(messageIds, BATCH_SIZE)) {
                        const stored = items.findStoredSourceIds(GMAIL_LEDGER_SOURCE, batch);
                        const newItems: NewLedgerItem[] = [];
                        for (const id of batch) {
                            if (stored.has(id)) {
                                continue;
                            }
                            const message = await mailbox.getMessage(id, labelNames);
                            if (message && reachedPerson(message)) {
                                newItems.push(toItem(message.summary, await processedOutcome(message)));
                            }
                        }
                        added += items.insert(newItems);
                        filtered += newItems.filter(item => item.outcome === 'filtered').length;
                    }
                    return { added, filtered };
                }

                /** `handled` for the handled label at the first sync, else `filtered` when `skip` says so; `null`: new. */
                async function processedOutcome(message: MailMessage): Promise<LedgerOutcome | null> {
                    if (doneLabelId != null && message.labelIds.includes(doneLabelId)) {
                        return 'handled';
                    }
                    return skip && (await skip(message.summary)) ? 'filtered' : null;
                }

                function toItem(message: GmailMessageSummary, outcome: LedgerOutcome | null): NewLedgerItem {
                    const subject = message.subject.trim() || '(no subject)';
                    return {
                        source: GMAIL_LEDGER_SOURCE,
                        sourceId: message.id,
                        place: message.threadId,
                        placeName: subject,
                        author: message.from.name || message.from.address || null,
                        title: shortenTitle(subject),
                        link: options.link
                            ? options.link(message.threadId)
                            : `https://mail.google.com/mail/u/0/#all/${message.threadId}`,
                        happenedAt: message.receivedAt,
                        syncedAt: now,
                        ...(outcome ? { processedAt: now, outcome, toldAt: now } : {}),
                    };
                }
            }

            /**
             * Asks `skip` again of the items still new, reading each one's metadata at the pace Gmail's quota allows, and
             * marks those it is true for `filtered`, processed and told. A message gone from the mailbox stays as it is.
             */
            async function refilter(
                now: Date,
                judge: NonNullable<GmailLedgerSourceOptions['skip']>,
            ): Promise<LedgerSyncReport> {
                const mailbox = await openMailbox();
                const ids = items.findNewSourceIds(GMAIL_LEDGER_SOURCE);
                const labelNames = ids.length > 0 ? namesById(await mailbox.listLabels()) : new Map<string, string>();
                let filtered = 0;
                for (const batch of splitIntoChunks(ids, BATCH_SIZE)) {
                    const matched: string[] = [];
                    for (const id of batch) {
                        const message = await mailbox.getMessage(id, labelNames);
                        if (message && (await judge(message.summary))) {
                            matched.push(id);
                        }
                    }
                    // Stored a batch at a time, as a sync stores: a refilter cut short keeps what it judged.
                    filtered += items.markNewSourceItemsProcessed(GMAIL_LEDGER_SOURCE, matched, {
                        outcome: 'filtered',
                        outcomeLink: null,
                        told: true,
                        at: now,
                    });
                }
                return { lines: [`${filtered} of ${ids.length} new items filtered`] };
            }

            /** The person's mailbox, signed in, its calls paced to Gmail's quota. */
            async function openMailbox() {
                const client = await gmail.authorize(options.account);
                // A server error is retried a few times with backoff by the API client.
                const call = { ...client.call, retryConfig: { retry: 5, statusCodesToRetry: [[500, 599]] } };
                let nextCallAt = 0;
                return { readHistory, currentHistoryId, listAllIds, getMessage, listLabels };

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
                async function getMessage(
                    id: string,
                    labelNames: ReadonlyMap<string, string>,
                ): Promise<MailMessage | null> {
                    try {
                        const { data } = await paced(() =>
                            client.gmail.users.messages.get(
                                {
                                    userId: 'me',
                                    id,
                                    format: 'metadata',
                                    metadataHeaders: [...GMAIL_MESSAGE_SUMMARY_HEADERS],
                                },
                                call,
                            ),
                        );
                        return {
                            summary: toGmailMessageSummary({ ...data, id }, labelNames),
                            labelIds: data.labelIds ?? [],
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

/** Whether the message came to the person: not a draft, spam or trash, and not their own sent mail alone. */
function reachedPerson(message: MailMessage): boolean {
    const labels = new Set(message.labelIds);
    if ([...labels].some(label => NOT_RECEIVED_LABELS.has(label))) {
        return false;
    }
    return !labels.has('SENT') || labels.has('INBOX');
}

/** Label names by id, from `labels.list`. */
function namesById(labels: { id?: string | null; name?: string | null }[]): Map<string, string> {
    const names = new Map<string, string>();
    for (const label of labels) {
        if (label.id && label.name) {
            names.set(label.id, label.name);
        }
    }
    return names;
}

/** Gmail's per-minute quota: 429, or 403 naming a rate limit or the quota, as it answers both. */
function isQuotaExceeded(error: unknown): boolean {
    const status = errorStatus(error);
    return status === 429 || (status === 403 && error instanceof Error && /quota|rate limit/i.test(error.message));
}

/** Whether the error is a 404 from the Gmail API: what was asked for is not there (any more). */
function isNotFound(error: unknown): boolean {
    return errorStatus(error) === 404;
}
