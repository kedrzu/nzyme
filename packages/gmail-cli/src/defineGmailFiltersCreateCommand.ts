import type { gmail_v1 } from '@googleapis/gmail';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';
import { commandPath } from '@nzyme/google-auth/utils/commandPath.js';

import type { GmailCommandParams } from './GmailCommandsOptions.js';
import type { FilterLabelIds, FilterPolicy } from './gmailFilters.js';
import { assertFilterLabelChange, assertFiltersScope, formatFilter, resolveFilterLabels } from './gmailFilters.js';
import { readLabelNames } from './readLabelNames.js';

/**
 * Defines `<prefix> filters create`: creates a filter whose action only adds and removes labels. There
 * is no forward option, and SPAM is refused, so no filter sends mail on or touches Spam. TRASH is
 * refused too unless the policy allows trash: then `--add TRASH` makes a filter that moves mail to the
 * Trash (kept 30 days), and only removing TRASH is refused. An identical filter is reported, not created
 * twice. Registered only when the project enables filters.
 * @__NO_SIDE_EFFECTS__
 */
export function defineGmailFiltersCreateCommand(params: GmailCommandParams, policy: FilterPolicy = {}): CommandClass {
    const { prefix } = params;
    const allowTrash = policy.allowTrash ?? false;
    const trashRule = allowTrash
        ? `A filter may not forward mail, nor add or remove SPAM. \`--add TRASH\` moves the mail it
                matches to the Trash, which keeps it 30 days: create one only after the person has
                explicitly agreed to that filter. Removing TRASH is refused.`
        : 'A filter may not forward mail, nor add or remove TRASH or SPAM.';
    const examples: [string, string][] = [
        [
            'Label and archive a newsletter',
            `$0 ${commandLine(prefix, 'filters create --from news@acme.com --add Newsletters --remove INBOX')}`,
        ],
        [
            'Label invoices with an attachment',
            `$0 ${commandLine(prefix, "filters create --query 'subject:invoice has:attachment' --add 'Finance/Invoices'")}`,
        ],
    ];
    if (allowTrash) {
        examples.push([
            'Move notifications the person agreed to bin to the Trash',
            `$0 ${commandLine(prefix, 'filters create --from noreply@tool.example --add TRASH')}`,
        ]);
    }

    return class GmailFiltersCreateCommand extends Command {
        static override paths = [commandPath(prefix, 'filters', 'create')];
        static override usage = Command.Usage({
            category: 'Gmail',
            description: allowTrash
                ? 'Create a filter that adds and removes labels, or moves mail to the Trash'
                : 'Create a filter that adds and removes labels',
            details: `
                Criteria: \`--from\` (the sender) and \`--query\` (Gmail search syntax, which also
                covers \`to:\`, \`subject:\`, \`has:attachment\`, \`larger:\` and \`-\` for negation). At
                least one is needed; both are ANDed.

                Action: \`--add\` and \`--remove\` take label names, matched case-insensitively; removing
                INBOX archives, removing UNREAD marks as read. A user label must exist
                (\`${commandLine(prefix, 'labels create')}\`). ${trashRule} Gmail applies a filter to new
                mail only.
            `,
            examples,
        });

        from = Option.String('--from', { description: 'The sender' });
        query = Option.String('--query', { description: 'A Gmail search the message must match' });
        add = Option.Array('--add', [], { description: 'A label to add; repeatable' });
        remove = Option.Array('--remove', [], { description: 'A label to remove; repeatable. INBOX archives' });
        account = Option.String('--account', { description: 'The account to act as; needed when several are usable' });

        override async run() {
            // Everything that can be refused is, before Gmail is called.
            const criteria = this.criteria();
            const change = { add: this.add, remove: this.remove };
            assertFilterLabelChange(change, { allowTrash });

            const client = await this.container.resolve(params.client).authorize(this.account);
            assertFiltersScope(client);
            const { gmail, call } = client;

            const labels = (await gmail.users.labels.list({ userId: 'me' }, call)).data.labels ?? [];
            const action = resolveFilterLabels(labels, change, { allowTrash });

            const [existing, labelNames] = await Promise.all([
                gmail.users.settings.filters.list({ userId: 'me' }, call),
                readLabelNames(client),
            ]);
            const same = existing.data.filter?.find(filter => isSameFilter({ filter, criteria, action }));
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
            const from = this.from?.trim();
            const query = this.query?.trim();
            const criteria: gmail_v1.Schema$FilterCriteria = {};
            if (from) {
                criteria.from = from;
            }

            if (query) {
                criteria.query = query;
            }

            if (!from && !query) {
                throw new UsageError('Pass a criterion: --from or --query.');
            }

            return criteria;
        }
    };
}

/** Params of {@link isSameFilter}. */
export interface IsSameFilterParams {
    /** The existing filter, from `filters.list`. */
    filter: gmail_v1.Schema$Filter;
    criteria: gmail_v1.Schema$FilterCriteria;
    action: FilterLabelIds;
}

/** Whether an existing filter has exactly these criteria, no other, and these labels in its action, and no forward. */
function isSameFilter(params: IsSameFilterParams) {
    const { filter, criteria, action } = params;
    const { criteria: theirCriteria = {}, action: theirAction = {} } = filter;
    return (
        sameCriteria(theirCriteria, criteria) &&
        !theirAction.forward &&
        sameIds(theirAction.addLabelIds, action.addLabelIds) &&
        sameIds(theirAction.removeLabelIds, action.removeLabelIds)
    );
}

/** Whether the criteria set on an existing filter are exactly ours; unset, `null` and `false` all mean "not a condition". */
function sameCriteria(theirs: gmail_v1.Schema$FilterCriteria, ours: gmail_v1.Schema$FilterCriteria) {
    const oursSet = new Map(Object.entries(ours));
    const theirsSet = Object.entries(theirs).filter(([, value]) => value != null && value !== false);
    return theirsSet.length === oursSet.size && theirsSet.every(([key, value]) => oursSet.get(key) === value);
}

function sameIds(theirs: string[] | null | undefined, ours: string[]) {
    const sorted = (theirs ?? []).toSorted();
    return sorted.length === ours.length && ours.toSorted().every((id, index) => id === sorted[index]);
}
