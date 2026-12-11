import type { GmailClient } from '@nzyme/gmail-cli/createGmailClient.js';
import { getHeader } from '@nzyme/gmail-cli/utils/getHeader.js';
import { filterNotNull } from '@nzyme/utils/array/filterNotNull.js';
import { assert } from '@nzyme/utils/assert.js';
import { waitFor } from '@nzyme/utils/waitFor.js';

import type { GmailSyncApi } from './syncGmail.js';

/**
 * The least time between two calls. Gmail allows 6,000 quota units a minute per user, and reading a message's metadata
 * costs 20, the most of the calls made here: 4 calls a second use at most 4,800, so the first import of a large mailbox
 * runs at an even pace rather than into the limit. The cheaper calls (listing, history, profile, labels) are few.
 */
const CALL_INTERVAL_MS = 250;
/** How long a call that ran into the per-minute quota waits before it is sent again, and how many times. */
const QUOTA_WAIT_MS = 60_000;
const QUOTA_RETRIES = 5;

/** {@link GmailSyncApi} on the Gmail API, authorised as the person. Read-only calls only. */
export function createGmailSyncApi({ gmail, call }: GmailClient): GmailSyncApi {
    // A server error is retried a few times with backoff by the client.
    const options = { ...call, retryConfig: { retry: 5, statusCodesToRetry: [[500, 599]] } };
    let nextCallAt = 0;

    /** Sends a call no sooner than the pace allows, and again after a wait when it ran into the quota. */
    async function request<T>(send: () => Promise<T>): Promise<T> {
        for (let attempt = 0; ; attempt++) {
            const now = Date.now();
            const at = Math.max(now, nextCallAt);
            nextCallAt = at + CALL_INTERVAL_MS;
            await waitFor(at - now);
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

    return {
        async currentHistoryId() {
            const { data } = await request(() => gmail.users.getProfile({ userId: 'me' }, options));
            assert(data.historyId, 'The Gmail profile has no history id');
            return data.historyId;
        },
        async listMessageIds(query, pageToken) {
            const { data } = await request(() =>
                gmail.users.messages.list({ userId: 'me', q: query, maxResults: 500, pageToken }, options),
            );
            return {
                ids: (data.messages ?? []).flatMap(message => (message.id ? [message.id] : [])),
                next: data.nextPageToken ?? undefined,
            };
        },
        async listHistory(startHistoryId, pageToken) {
            try {
                const { data } = await request(() =>
                    gmail.users.history.list(
                        {
                            userId: 'me',
                            startHistoryId,
                            historyTypes: ['messageAdded', 'labelRemoved'],
                            maxResults: 500,
                            pageToken,
                        },
                        options,
                    ),
                );
                const messageIds = (data.history ?? []).flatMap(record => [
                    ...(record.messagesAdded ?? []).map(added => added.message?.id),
                    // Taken out of spam or the trash: it may reach the person only now.
                    ...(record.labelsRemoved ?? [])
                        .filter(removed => removed.labelIds?.some(label => label === 'SPAM' || label === 'TRASH'))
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
        },
        async getMessage(id) {
            try {
                const { data } = await request(() =>
                    gmail.users.messages.get(
                        { userId: 'me', id, format: 'metadata', metadataHeaders: ['From', 'Subject'] },
                        options,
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
        },
        async listLabels() {
            const { data } = await request(() => gmail.users.labels.list({ userId: 'me' }, options));
            return (data.labels ?? []).flatMap(label =>
                label.id && label.name ? [{ id: label.id, name: label.name }] : [],
            );
        },
    };
}

function isNotFound(error: unknown): boolean {
    return error instanceof Error && 'status' in error && error.status === 404;
}

/** Gmail's per-minute quota: 429, or 403 naming a rate limit or the quota, as it answers both. */
function isQuotaExceeded(error: unknown): boolean {
    if (!(error instanceof Error && 'status' in error)) {
        return false;
    }
    return error.status === 429 || (error.status === 403 && /quota|rate limit/i.test(error.message));
}
