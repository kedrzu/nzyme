// What the filter commands share: the scope check, the labels a filter may change, and how a filter
// is printed.
//
// A filter acts on every future message without anyone looking, so its action is held to labels: it may
// add and remove them (removing INBOX archives), never forward, and never touch TRASH or SPAM, so no
// filter can bin mail or hide it in Spam, nor keep spam out of the Spam folder.

import type { gmail_v1 } from '@googleapis/gmail';

import { UsageError } from '@nzyme/cli-core';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { immutable } from '@nzyme/utils/immutable.js';
import { equalIgnoreCase } from '@nzyme/utils/string/equalIgnoreCase.js';

import type { GmailClient } from './createGmailClient.js';
import { ensureLabel } from './ensureLabel.js';
import { GMAIL_SETTINGS_SCOPE } from './gmailService.js';
import { formatFileSize } from './utils/formatFileSize.js';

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

/**
 * Refuses, before anything is read or written, a label change no filter may make: an empty one, TRASH or
 * SPAM, a label that marks what a message is (SENT, DRAFT, CHAT), or one label both added and removed.
 */
export function assertFilterLabelChange(change: FilterLabelChange): void {
    if (change.add.length === 0 && change.remove.length === 0) {
        throw new UsageError('Pass --add or --remove: a filter may only add and remove labels.');
    }

    for (const name of [...change.add, ...change.remove]) {
        const upper = name.trim().toUpperCase();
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

/** Params of {@link resolveFilterLabels}. */
export interface ResolveFilterLabelsParams {
    client: GmailClient;
    /** The account's labels, from `labels.list`. */
    labels: gmail_v1.Schema$Label[];
    /** Checked by {@link assertFilterLabelChange}. */
    change: FilterLabelChange;
    /** Create a user label `add` names that does not exist; otherwise a missing one is an error. */
    createLabels: boolean;
}

/** The label ids of a filter's action. */
export interface FilterLabelIds {
    addLabelIds: string[];
    removeLabelIds: string[];
}

/**
 * Resolves label names to ids: system labels by name, user labels case-insensitively. Every name is
 * resolved before a label is created, so a typo creates nothing; a missing label to remove is always an
 * error.
 */
export async function resolveFilterLabels(params: ResolveFilterLabelsParams): Promise<FilterLabelIds> {
    const { client, labels, change, createLabels } = params;
    const removeLabelIds = change.remove.map(name => findLabelId(labels, name) ?? missingLabel(labels, name, false));
    const add = change.add.map(name => ({ name, id: findLabelId(labels, name) }));
    const missing = add.filter(label => label.id === undefined).map(label => label.name);
    if (missing.length > 0 && !createLabels) {
        missingLabel(labels, missing.join("', '"), true);
    }

    const addLabelIds: string[] = [];
    for (const { name, id } of add) {
        addLabelIds.push(id ?? (await ensureLabel({ client, labels, name: name.trim() })).id);
    }

    return { addLabelIds, removeLabelIds };
}

/**
 * A filter on one line, tab-separated: its id, its criteria and its action, labels by name. A forward
 * set outside this CLI is shown too, so the list hides nothing.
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

/** A label's id: a system label a filter may change by its name, a user label by its name, case-insensitively. */
function findLabelId(labels: gmail_v1.Schema$Label[], name: string): string | undefined {
    const trimmed = name.trim();
    if (FILTER_SYSTEM_LABELS.includes(trimmed.toUpperCase())) {
        return trimmed.toUpperCase();
    }

    return (
        labels.find(label => label.type === 'user' && label.name != null && equalIgnoreCase(label.name, trimmed))?.id ??
        undefined
    );
}

function missingLabel(labels: gmail_v1.Schema$Label[], names: string, canCreate: boolean): never {
    const available = labels
        .filter(label => label.type === 'user')
        .map(label => label.name)
        .join(', ');
    const hint = canCreate ? 'pass --create-labels to create it, or create it with labels create' : 'nothing to remove';
    throw new UsageError(`Label '${names}' not found; ${hint}. User labels: ${available || 'none'}.`);
}
