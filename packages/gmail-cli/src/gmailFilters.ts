// What the filter commands share: the scope check, the labels a filter may change, and how a filter
// is printed.
//
// A filter acts on every future message without anyone looking, so its action is held to labels: it may
// add and remove them (removing INBOX archives), never forward, and never touch SPAM, so no filter can
// hide mail in Spam, nor keep spam out of the Spam folder. TRASH is refused too, unless the project opts
// in to filters that move mail to the Trash (which keeps it 30 days); removing TRASH is refused always.

import type { gmail_v1 } from '@googleapis/gmail';

import { UsageError } from '@nzyme/cli-core';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { formatFileSize } from '@nzyme/utils/formatFileSize.js';
import { immutable } from '@nzyme/utils/immutable.js';

import type { GmailClient } from './defineGmailClient.js';
import { GMAIL_SETTINGS_SCOPE } from './gmailService.js';
import { resolveLabelId } from './utils/resolveLabelId.js';

/** Labels no filter may add or remove: they bin mail, mark it as spam, or keep it out of Spam. */
const REFUSED_LABELS = immutable(['TRASH', 'SPAM']);

/** Gmail's own labels a filter may add or remove, addressed by name. */
const FILTER_SYSTEM_LABELS = immutable([
    'INBOX',
    'UNREAD',
    'STARRED',
    'IMPORTANT',
    'CATEGORY_PERSONAL',
    'CATEGORY_SOCIAL',
    'CATEGORY_PROMOTIONS',
    'CATEGORY_UPDATES',
    'CATEGORY_FORUMS',
]);

/** Gmail's own labels that mark what a message is, not where it goes; no filter sets them. */
const FIXED_SYSTEM_LABELS = immutable(['SENT', 'DRAFT', 'CHAT']);

/**
 * Throws, asking for a new sign-in, when the account signed in before the project enabled the filter
 * commands and so never granted their scope.
 */
export function assertFiltersScope(client: GmailClient): void {
    if (!client.scopes.includes(GMAIL_SETTINGS_SCOPE)) {
        throw new UsageError(
            `${client.email} has not granted the permission to manage Gmail filters (gmail.settings.basic): ` +
                `it signed in before the filter commands were enabled. Sign in again with ` +
                `\`${client.signInCommand} --login-hint ${client.email}\`.`,
        );
    }
}

/** The labels a filter adds and removes, by name, as `filters create` takes them. */
export interface FilterLabelChange {
    add: string[];
    remove: string[];
}

/** What the project allows a filter beyond labels. */
export interface FilterPolicy {
    /** Whether a filter may add TRASH, moving the mail it matches to the Trash. Default `false`. */
    allowTrash?: boolean;
}

/**
 * Refuses, before anything is read or written, a label change no filter may make: an empty one, SPAM,
 * TRASH (adding it is allowed when the policy allows trash), a label that marks what a message is (SENT,
 * DRAFT, CHAT), or one label both added and removed.
 */
export function assertFilterLabelChange(change: FilterLabelChange, policy: FilterPolicy = {}): void {
    if (change.add.length === 0 && change.remove.length === 0) {
        throw new UsageError('Pass --add or --remove: a filter may only add and remove labels.');
    }

    if (policy.allowTrash) {
        for (const name of change.remove) {
            if (name.trim().toUpperCase() === 'TRASH') {
                throw new UsageError('A filter may not remove TRASH: no filter keeps mail out of the Trash.');
            }
        }
    }

    for (const name of [...change.add, ...change.remove]) {
        const upper = name.trim().toUpperCase();
        if (policy.allowTrash && upper === 'TRASH') {
            continue;
        }

        if (REFUSED_LABELS.includes(upper)) {
            throw new UsageError(
                `A filter may not add or remove ${upper}: no filter moves mail to the Trash or Spam, or keeps it out of them.`,
            );
        }

        if (FIXED_SYSTEM_LABELS.includes(upper)) {
            throw new UsageError(`A filter cannot add or remove ${upper}.`);
        }
    }

    const removed = new Set(change.remove.map(name => name.trim().toLowerCase()));
    const both = change.add.find(name => removed.has(name.trim().toLowerCase()));
    if (both) {
        throw new UsageError(`Label '${both}' is both added and removed.`);
    }
}

/** The label ids of a filter's action. */
export interface FilterLabelIds {
    addLabelIds: string[];
    removeLabelIds: string[];
}

/**
 * Resolves label names to ids: the system labels a filter may change by name, any other label by its
 * name, ignoring case. Every label must exist, so a typo creates nothing. A label named twice, in any
 * case or spacing, is one id, so the action is the one an identical existing filter has. TRASH resolves
 * only when the policy allows trash; {@link assertFilterLabelChange} has already refused it otherwise.
 * @__NO_SIDE_EFFECTS__
 */
export function resolveFilterLabels(
    labels: gmail_v1.Schema$Label[],
    change: FilterLabelChange,
    policy: FilterPolicy = {},
): FilterLabelIds {
    const systemLabels = policy.allowTrash ? [...FILTER_SYSTEM_LABELS, 'TRASH'] : FILTER_SYSTEM_LABELS;
    return { addLabelIds: ids(change.add), removeLabelIds: ids(change.remove) };

    function ids(names: string[]) {
        return [...new Set(names.map(name => resolveLabelId({ labels, name, systemLabels })))];
    }
}

/**
 * A filter on one line, tab-separated: its id, its criteria and its action, labels by name. A forward
 * set outside this CLI is shown too, so the list hides nothing.
 * @__NO_SIDE_EFFECTS__
 */
export function formatFilter(filter: gmail_v1.Schema$Filter, labelNames: Map<string, string>): string {
    const { criteria = {}, action = {} } = filter;
    const conditions = [
        criteria.from && `from: ${criteria.from}`,
        criteria.to && `to: ${criteria.to}`,
        criteria.subject && `subject: ${criteria.subject}`,
        criteria.query && `query: ${criteria.query}`,
        criteria.negatedQuery && `not: ${criteria.negatedQuery}`,
        criteria.hasAttachment && 'has attachment',
        criteria.excludeChats && 'no chats',
        criteria.size != null && `${criteria.sizeComparison ?? 'larger'} than ${formatFileSize(criteria.size)}`,
    ];
    const name = (id: string) => labelNames.get(id) ?? id;
    const actions = [
        action.addLabelIds?.length && `add: ${action.addLabelIds.map(name).join(', ')}`,
        action.removeLabelIds?.length && `remove: ${action.removeLabelIds.map(name).join(', ')}`,
        action.forward && `forward: ${action.forward}`,
    ];

    return formatTsvLine([filter.id ?? '', conditions.filter(Boolean).join('; '), actions.filter(Boolean).join('; ')]);
}
