import type { gmail_v1 } from '@googleapis/gmail';

import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { getHeader } from './utils/getHeader.js';
import type { MailAddress } from './utils/parseMailAddresses.js';
import { parseMailAddresses } from './utils/parseMailAddresses.js';

/**
 * A message as its metadata describes it, no body: what a hook needs to judge it (who sent it, to whom, its subject,
 * its labels). Built by {@link toGmailMessageSummary} from a `users.messages.get` response in the `metadata` format.
 */
export interface GmailMessageSummary {
    id: string;
    threadId: string;
    /** The sender; its address is empty when the message has no `From`. */
    from: MailAddress;
    to: MailAddress[];
    subject: string;
    /** The label names, Gmail's own too (`INBOX`, `UNREAD`); an id with no known label stays the id. */
    labels: string[];
    /** When Gmail received it. */
    receivedAt: Date;
}

/** The headers a `users.messages.get` in the `metadata` format must ask for to build a summary. */
export const GMAIL_MESSAGE_SUMMARY_HEADERS = immutable(['From', 'To', 'Subject']);

/**
 * The summary of a message read in the `metadata` format with {@link GMAIL_MESSAGE_SUMMARY_HEADERS}, its label ids
 * named through `labelNames` (id to name, as one `labels.list` gives them). Throws when the message has no id or
 * thread.
 * @__NO_SIDE_EFFECTS__
 */
export function toGmailMessageSummary(
    message: gmail_v1.Schema$Message,
    labelNames: ReadonlyMap<string, string>,
): GmailMessageSummary {
    assert(message.id, 'A Gmail message came without its id');
    assert(message.threadId, 'A Gmail message came without its thread');
    const headers = message.payload?.headers ?? undefined;
    return {
        id: message.id,
        threadId: message.threadId,
        from: parseMailAddresses(getHeader(headers, 'From'))[0] ?? { name: null, address: '' },
        to: parseMailAddresses(getHeader(headers, 'To')),
        subject: getHeader(headers, 'Subject'),
        labels: (message.labelIds ?? []).map(id => labelNames.get(id) ?? id),
        receivedAt: new Date(Number(message.internalDate)),
    };
}
