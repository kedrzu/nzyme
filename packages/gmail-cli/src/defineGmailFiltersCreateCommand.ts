import type { gmail_v1 } from '@googleapis/gmail';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { createGmailClient } from './createGmailClient.js';
import type { GmailCommandParams } from './GmailCommandsOptions.js';
import type { FilterLabelIds } from './gmailFilters.js';
import { assertFilterLabelChange, assertFiltersScope, formatFilter, resolveFilterLabels } from './gmailFilters.js';
import { readLabelNames } from './readLabelNames.js';

const SIZE_UNITS = immutable({ '': 1, K: 1024, M: 1024 * 1024 });

/** Every criterion a filter is compared on to find an identical one. */
const CRITERIA_KEYS = immutable([
    'from',
    'to',
    'subject',
    'query',
    'negatedQuery',
    'hasAttachment',
    'excludeChats',
    'size',
    'sizeComparison',
] as const);

/**
 * Defines `<prefix> filters create`: creates a filter whose action only adds and removes labels. There
 * is no forward option, and TRASH and SPAM are refused, so no filter sends mail on, bins it or touches
 * Spam. An identical filter is reported, not created twice. Registered only when the project enables
 * filters.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailFiltersCreateCommand(params: GmailCommandParams): CommandClass {
    const { prefix } = params;

    return class GmailFiltersCreateCommand extends Command {
        static override paths = [commandPath(prefix, 'filters', 'create')];
        static override usage = Command.Usage({
            category: 'Gmail',
            description: 'Create a filter that adds and removes labels',
            details: `
                Criteria: \`--from\`, \`--to\`, \`--subject\`, \`--query\` (Gmail search syntax),
                \`--negated-query\` (mail matching it is skipped), \`--has-attachment\`,
                \`--exclude-chats\`, \`--larger\` or \`--smaller\` (bytes, or with K or M). At least one
                is needed; they are ANDed.

                Action: \`--add\` and \`--remove\` take label names, matched case-insensitively; removing
                INBOX archives, removing UNREAD marks as read. A user label to add must exist, or
                \`--create-labels\` creates it. A filter may not forward mail, nor add or remove TRASH
                or SPAM. Gmail applies a filter to new mail only.
            `,
            examples: [
                [
                    'Label and archive a newsletter',
                    `$0 ${commandLine(prefix, 'filters create --from news@acme.com --add Newsletters --remove INBOX')}`,
                ],
                [
                    'Label invoices, creating the label',
                    `$0 ${commandLine(prefix, "filters create --subject invoice --has-attachment --add 'Finance/Invoices' --create-labels")}`,
                ],
            ],
        });

        from = Option.String('--from', { description: 'The sender' });
        to = Option.String('--to', { description: 'A recipient' });
        subject = Option.String('--subject', { description: 'Words in the subject' });
        query = Option.String('--query', { description: 'A Gmail search the message must match' });
        negatedQuery = Option.String('--negated-query', { description: 'A Gmail search the message must not match' });
        hasAttachment = Option.Boolean('--has-attachment', false, { description: 'Only messages with an attachment' });
        excludeChats = Option.Boolean('--exclude-chats', false, { description: 'Skip chat messages' });
        larger = Option.String('--larger', { description: 'Only messages larger than this: bytes, or with K or M' });
        smaller = Option.String('--smaller', { description: 'Only messages smaller than this: bytes, or with K or M' });
        add = Option.Array('--add', [], { description: 'A label to add; repeatable' });
        remove = Option.Array('--remove', [], { description: 'A label to remove; repeatable. INBOX archives' });
        createLabels = Option.Boolean('--create-labels', false, {
            description: 'Create a missing user label to add, instead of failing',
        });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            // Everything that can be refused is, before Gmail is called.
            const criteria = this.criteria();
            const change = { add: this.add, remove: this.remove };
            assertFilterLabelChange(change);

            const client = await createGmailClient({
                auth: this.container.resolve(params.auth),
                params,
                binaryName: this.cli.binaryName,
                account: this.account,
            });
            assertFiltersScope(client);
            const { gmail, call } = client;

            const labels = (await gmail.users.labels.list({ userId: 'me' }, call)).data.labels ?? [];
            const action = await resolveFilterLabels({ client, labels, change, createLabels: this.createLabels });

            const [existing, labelNames] = await Promise.all([
                gmail.users.settings.filters.list({ userId: 'me' }, call),
                readLabelNames(client),
            ]);
            const same = existing.data.filter?.find(filter => isSameFilter(filter, criteria, action));
            if (same) {
                this.context.stdout.write(`Filter exists: ${formatFilter(same, labelNames)}`);
                return;
            }

            const created = await gmail.users.settings.filters.create(
                {
                    userId: 'me',
                    requestBody: {
                        criteria,
                        action: {
                            addLabelIds: action.addLabelIds.length > 0 ? action.addLabelIds : undefined,
                            removeLabelIds: action.removeLabelIds.length > 0 ? action.removeLabelIds : undefined,
                        },
                    },
                },
                call,
            );

            this.context.stdout.write(`Filter created: ${formatFilter(created.data, labelNames)}`);
        }

        private criteria(): gmail_v1.Schema$FilterCriteria {
            if (this.larger !== undefined && this.smaller !== undefined) {
                throw new UsageError('Pass --larger or --smaller, not both.');
            }

            const criteria: gmail_v1.Schema$FilterCriteria = {};
            for (const [key, value] of [
                ['from', this.from],
                ['to', this.to],
                ['subject', this.subject],
                ['query', this.query],
                ['negatedQuery', this.negatedQuery],
            ] as const) {
                if (value?.trim()) {
                    criteria[key] = value.trim();
                }
            }

            if (this.hasAttachment) {
                criteria.hasAttachment = true;
            }

            if (this.excludeChats) {
                criteria.excludeChats = true;
            }

            const size = this.larger ?? this.smaller;
            if (size !== undefined) {
                criteria.size = parseSize(size);
                criteria.sizeComparison = this.larger === undefined ? 'smaller' : 'larger';
            }

            // Skipping chats narrows a filter but matches nothing on its own.
            if (CRITERIA_KEYS.every(key => key === 'excludeChats' || criteria[key] === undefined)) {
                throw new UsageError(
                    'Pass a criterion: --from, --to, --subject, --query, --negated-query, --has-attachment, --larger or --smaller.',
                );
            }

            return criteria;
        }
    };
}

/** A size in bytes from `1500`, `200K` or `5M`. */
function parseSize(text: string): number {
    const match = /^(\d+)\s*([KM]?)B?$/i.exec(text.trim());
    const unit = match?.[2]?.toUpperCase();
    if (!match?.[1] || (unit !== '' && unit !== 'K' && unit !== 'M')) {
        throw new UsageError(`A size is bytes, or a number with K or M (200K, 5M), got '${text}'.`);
    }

    return Number(match[1]) * SIZE_UNITS[unit];
}

/** Whether an existing filter has these criteria and these labels in its action, and no forward. */
function isSameFilter(
    filter: gmail_v1.Schema$Filter,
    criteria: gmail_v1.Schema$FilterCriteria,
    action: FilterLabelIds,
) {
    const { criteria: theirCriteria = {}, action: theirAction = {} } = filter;
    return (
        CRITERIA_KEYS.every(key => criterion(criteria[key]) === criterion(theirCriteria[key])) &&
        !theirAction.forward &&
        sameIds(theirAction.addLabelIds, action.addLabelIds) &&
        sameIds(theirAction.removeLabelIds, action.removeLabelIds)
    );
}

/** A criterion as compared: unset, `null` and `false` all mean "not a condition". */
function criterion(value: string | number | boolean | null | undefined) {
    return value === null || value === false ? undefined : value;
}

function sameIds(theirs: string[] | null | undefined, ours: string[]) {
    const sorted = (theirs ?? []).toSorted();
    return sorted.length === ours.length && ours.toSorted().every((id, index) => id === sorted[index]);
}
