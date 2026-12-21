import type { GmailClientShape } from '@nzyme/gmail-cli/defineGmailClient.js';
import { ensureLabel } from '@nzyme/gmail-cli/ensureLabel.js';
import { findLabel } from '@nzyme/gmail-cli/utils/findLabel.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { errorStatus } from '@nzyme/utils/errorStatus.js';

import type {
    LedgerDeferralHandler,
    LedgerDeferralHandlerShape,
    LedgerExpiryDecision,
} from '../../LedgerDeferralHandler.js';
import { defineLedgerDeferralHandler } from '../../LedgerDeferralHandler.js';
import type { LedgerDeferral } from '../../LedgerDeferrals.js';
import { LedgerDeferrals } from '../../LedgerDeferrals.js';
import type { LedgerDeferralAction, LedgerItem } from '../../ledgerSchema.js';
import { GMAIL_LEDGER_SOURCE } from './defineGmailLedgerSource.js';

/** Options of {@link defineGmailDeferralHandler}. */
export interface GmailDeferralHandlerOptions {
    /** The person's Gmail, the client the Gmail ledger source reads through. */
    gmail: Injectable<GmailClientShape>;
    /** Which signed-in account, as the source takes it; unset picks the only usable one. */
    account?: string;
    /**
     * The label a thread carries while one of its mails has actions planned, `Auto` by default; the person cancels them
     * by taking it off. It must be a label of its own: it comes off once the actions are done, and a thread without it
     * goes back to the agent. `false` or a blank name uses none, so only the thread's state decides.
     */
    plannedLabel?: string | false;
}

/** One label to put on a thread or take off it. */
interface LabelChange {
    name: string;
    add: boolean;
}

/** What is left of a thread: its messages but for drafts and those in the Trash. */
interface LiveMessage {
    id: string;
    receivedAt: number;
    labelIds: string[];
}

/**
 * What `ledger expire` does with deferred mail without the agent: `label:X` (created when missing), `unlabel:X`,
 * `archive`, `trash` and `read`, on the mail's whole thread and in one change, the last action on a label winning.
 *
 * A thread the person starred, took {@link GmailDeferralHandlerOptions.plannedLabel} off, or that has a newer message
 * goes back to the agent. The message of another deferred mail of the thread is no news when that mail has actions of
 * its own due by the same day. A thread with nothing left outside the Trash is `gone`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailDeferralHandler(options: GmailDeferralHandlerOptions): LedgerDeferralHandler {
    /** Empty when no label is used. */
    const plannedName = options.plannedLabel === false ? '' : (options.plannedLabel ?? 'Auto').trim();

    return defineLedgerDeferralHandler({
        name: 'GmailDeferralHandler',
        source: GMAIL_LEDGER_SOURCE,
        actions: {
            label: { argument: 'label', description: "the mail's thread gets the label, created when missing" },
            unlabel: { argument: 'label', description: 'the thread loses the label' },
            archive: { description: 'the thread leaves the inbox' },
            trash: { description: 'the thread goes to the Trash' },
            read: { description: 'the thread is marked read' },
        },
        deps: { gmail: options.gmail, deferrals: LedgerDeferrals },
        setup({ gmail, deferrals }): LedgerDeferralHandlerShape {
            let opened: ReturnType<typeof openMailbox> | undefined;
            return { decide, perform, showPlan };

            async function decide(deferral: LedgerDeferral): Promise<LedgerExpiryDecision> {
                const { item } = deferral;
                const { readThread, findLabelId } = await mailbox();
                const messages = await readThread(item.place);
                if (messages.length === 0) {
                    return { result: 'gone', reason: 'already in the Trash or deleted' };
                }
                const labelIds = new Set(messages.flatMap(message => message.labelIds));
                if (plannedName && !labelIds.has(findLabelId(plannedName) ?? '')) {
                    return { result: 'review', reason: `no label ${plannedName}` };
                }
                if (labelIds.has('STARRED')) {
                    return { result: 'review', reason: 'starred' };
                }
                const known = new Set([item, ...deferrals.listPlannedSiblings(deferral)].map(other => other.sourceId));
                if (messages.some(({ id, receivedAt }) => receivedAt > item.happenedAt.getTime() && !known.has(id))) {
                    return { result: 'review', reason: 'a newer message in the thread' };
                }
                return { result: 'act', reason: 'nothing changed since' };
            }

            async function perform({ item, actions }: LedgerDeferral) {
                const changes = actions.map(toLabelChange);
                if (plannedName && !isPlannedElsewhere(item)) {
                    changes.push({ name: plannedName, add: false });
                }
                await (await mailbox()).changeLabels(item.place, changes);
            }

            async function showPlan(item: LedgerItem, actions: readonly LedgerDeferralAction[]) {
                const add = actions.length > 0;
                if (!plannedName || (!add && isPlannedElsewhere(item))) {
                    return;
                }
                try {
                    await (await mailbox()).changeLabels(item.place, [{ name: plannedName, add }]);
                } catch (error) {
                    // Nothing to take the label off.
                    if (add || errorStatus(error) !== 404) {
                        throw error;
                    }
                }
            }

            /** Whether another mail of the thread still has actions planned, on whatever day. */
            function isPlannedElsewhere(item: LedgerItem) {
                return deferrals
                    .listOpen()
                    .some(
                        other =>
                            other.item.source === item.source &&
                            other.item.place === item.place &&
                            other.item.id !== item.id &&
                            other.actions.length > 0,
                    );
            }

            /** The mailbox, signed in and its labels listed once a command. */
            function mailbox() {
                return (opened ??= openMailbox());
            }

            async function openMailbox() {
                const client = await gmail.authorize(options.account);
                const { users } = client.gmail;
                const labels = (await users.labels.list({ userId: 'me' }, client.call)).data.labels ?? [];
                return { readThread, findLabelId, changeLabels };

                /** The thread's messages, none when Gmail no longer has it. */
                async function readThread(id: string): Promise<LiveMessage[]> {
                    try {
                        const { data } = await users.threads.get({ userId: 'me', id, format: 'minimal' }, client.call);
                        return (data.messages ?? [])
                            .map(message => ({
                                id: message.id ?? '',
                                receivedAt: Number(message.internalDate),
                                labelIds: message.labelIds ?? [],
                            }))
                            .filter(({ labelIds }) => !labelIds.includes('DRAFT') && !labelIds.includes('TRASH'));
                    } catch (error) {
                        if (errorStatus(error) === 404) {
                            return [];
                        }
                        throw error;
                    }
                }

                function findLabelId(name: string) {
                    return findLabel(labels, name)?.id;
                }

                /** Makes the changes in one write, the last one of a label winning; none when there is nothing to change. */
                async function changeLabels(threadId: string, changes: LabelChange[]) {
                    const addLabelIds: string[] = [];
                    const removeLabelIds: string[] = [];
                    for (const { name, add } of new Map(changes.map(it => [it.name.toLowerCase(), it])).values()) {
                        const id = add ? await ensureLabelId(name) : findLabelId(name);
                        if (id) {
                            (add ? addLabelIds : removeLabelIds).push(id);
                        }
                    }
                    if (addLabelIds.length + removeLabelIds.length > 0) {
                        await users.threads.modify(
                            { userId: 'me', id: threadId, requestBody: { addLabelIds, removeLabelIds } },
                            client.call,
                        );
                    }
                }

                async function ensureLabelId(name: string) {
                    const { id, created } = await ensureLabel({ client, labels, name });
                    if (created) {
                        // The next thread finds it instead of creating it again, which Gmail refuses.
                        labels.push({ id, name });
                    }
                    return id;
                }
            }
        },
    });
}

function toLabelChange({ name, argument }: LedgerDeferralAction): LabelChange {
    switch (name) {
        // Gmail lists its own labels like any other, each named as its id.
        case 'archive':
            return { name: 'INBOX', add: false };
        case 'trash':
            return { name: 'TRASH', add: true };
        case 'read':
            return { name: 'UNREAD', add: false };
        case 'label':
        case 'unlabel':
            return { name: argument ?? '', add: name === 'label' };
        default:
            throw new Error(`Unknown Gmail action "${name}"`);
    }
}
