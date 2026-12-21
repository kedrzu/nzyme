import { randomUUID } from 'node:crypto';

import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { sumOver } from '@nzyme/utils/array/sumOver.js';
import { assert } from '@nzyme/utils/assert.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { LedgerClock } from './LedgerClock.js';
import type { LedgerDeferralHandler, LedgerDeferralHandlerShape } from './LedgerDeferralHandler.js';
import type { LedgerDeferral, LedgerFinishParams } from './LedgerDeferrals.js';
import { LedgerDeferrals } from './LedgerDeferrals.js';
import type { LedgerItemState } from './LedgerItems.js';
import { LedgerItems } from './LedgerItems.js';
import type { LedgerItem, LedgerOutcome } from './ledgerSchema.js';
import { LEDGER_OUTCOMES } from './ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from './LedgerSource.js';
import {
    checkDeferralActions,
    formatActionUsage,
    formatDeferralActions,
    parseDeferralAction,
    REVIEW,
} from './utils/deferralActions.js';
import { firstLine } from './utils/firstLine.js';
import { parseLocalDay } from './utils/parseLocalDay.js';

/** Options of {@link defineLedgerCommands}. */
export interface LedgerCommandsOptions {
    /**
     * What `sync` reads, in the order it reads them (a long first import best last). Names must be unique. A source is
     * resolved only by the `sync` that reads it.
     */
    sources: readonly LedgerSource[];
    /**
     * What `expire` can do with deferred items instead of returning them to the queue, one handler per source. An item
     * whose source has none always comes back, and `defer --then` takes only `review` for it. A handler is resolved
     * only when an item of its source is deferred or expires.
     */
    deferralHandlers?: readonly LedgerDeferralHandler[];
    /** The commands' first word; `ledger` by default. */
    prefix?: string;
}

/** The source of what the agent did itself (`note`), never a synced one. */
const AGENT_SOURCE = 'agent';
const DEFAULT_LIMIT = 50;
/**
 * The outcomes `mark` and `note` give: all but `filtered`, which is a source's verdict on mail the person's filters
 * labelled, never the agent's. `list --outcome` still takes every outcome.
 */
const AGENT_OUTCOMES = [
    'task',
    'comment',
    'archived',
    'nothing',
    'triage',
    'handled',
] as const satisfies readonly Exclude<LedgerOutcome, 'filtered'>[];

/**
 * Defines `ledger …`: the person's ledger of everything that reached them and what it led to. `sync` brings in what
 * is new from the sources; the rest is how the agent works through it: `status`, `list`, `show`, then `mark`,
 * `told`, `link` and `unlink`, `note` for what the agent did itself, and `defer`, `deferred` and `expire` for what
 * waits until a day. Output is one line per item, its title the first line of its message (the whole of a short one),
 * never the message itself: the agent reads that from the source. Throws when two sources share a name, one is named
 * `agent`, two deferral handlers act on one source, or one names an action `review`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLedgerCommands(options: LedgerCommandsOptions): CommandClass[] {
    const PREFIX = options.prefix ?? 'ledger';
    const sources = options.sources;
    const sourceNames = sources.map(source => source.name);
    for (const [index, name] of sourceNames.entries()) {
        if (name === AGENT_SOURCE) {
            throw new Error(`A ledger source cannot be named "${AGENT_SOURCE}": that is what \`note\` records`);
        }
        if (sourceNames.indexOf(name) !== index) {
            throw new Error(`Two ledger sources are named "${name}": each needs its own name`);
        }
    }
    const handlers = options.deferralHandlers ?? [];
    for (const [index, handler] of handlers.entries()) {
        if (handlers.findIndex(other => other.source === handler.source) !== index) {
            throw new Error(`Two deferral handlers act on "${handler.source}": a source takes one`);
        }
        if (Object.hasOwn(handler.actions, REVIEW)) {
            throw new Error(
                `A deferral handler cannot name an action "${REVIEW}": the ledger gives it its own meaning`,
            );
        }
    }
    /** What `--then` takes besides `review`, whatever the item's source. */
    const actionUsages = [...new Set(handlers.flatMap(handler => formatActionUsages(handler)))];
    /** What `--source` filters take: the sources, and what the agent recorded itself. */
    const filterSources = [...sourceNames, AGENT_SOURCE];
    const countedWhole = sources.filter(source => source.countedWhole).map(source => source.name);
    const refilterSources = sources.filter(source => source.refilters);
    const refilterNames = refilterSources.map(source => source.name);
    const syncExamples: [string, string][] = [['Sync every source', `${PREFIX} sync`]];
    if (sourceNames[0]) {
        syncExamples.push(['Sync one source', `${PREFIX} sync ${sourceNames[0]}`]);
    }

    abstract class LedgerCommand extends Command {
        /** The ledger's items, opened on first use: a command that reads none (`--help`) opens nothing. */
        protected get items() {
            return this.container.resolve(LedgerItems);
        }

        /** What is deferred, opened on first use as the items are. */
        protected get deferrals() {
            return this.container.resolve(LedgerDeferrals);
        }

        /** The instance of the handler of the item's source: one for the whole command. */
        protected resolveHandler(item: LedgerItem): LedgerDeferralHandlerShape | undefined {
            const handler = findHandler(item);
            return handler && this.container.resolve(handler);
        }

        /** The start of the local day an option names, or `null` after reporting that it names none. */
        protected parseDay(option: string, value: string): Date | null {
            const day = parseLocalDay(value);
            if (!day) {
                this.context.stderr.write(`Invalid ${option} "${value}": a date (2027-01-10)\n`);
            }
            return day;
        }

        /** The time now, as the ledger records it. */
        protected now() {
            return this.container.resolve(LedgerClock)();
        }

        /** The ids as numbers, or `undefined` after reporting one that is not an item id or names no item. */
        protected parseExistingIds(values: string[]): number[] | undefined {
            const ids = values.map(value => Number(value));
            const invalid = values.filter((_, index) => !Number.isSafeInteger(ids[index]) || (ids[index] ?? 0) <= 0);
            if (invalid.length > 0) {
                this.context.stderr.write(`Not an item id: ${invalid.join(', ')}\n`);
                return undefined;
            }

            const missing = this.items.findMissingIds(ids);
            if (missing.length > 0) {
                this.context.stderr.write(`No item with id: ${missing.join(', ')}. Nothing was changed.\n`);
                return undefined;
            }
            return ids;
        }

        /** Whether the value is one of the values; when not, reports it after `label` with the values it can be. */
        protected checkOneOf<T extends string>(values: readonly T[], value: string, label: string): value is T {
            if (values.some(candidate => candidate === value)) {
                return true;
            }
            this.context.stderr.write(`${label}: one of ${values.join(', ')}\n`);
            return false;
        }

        /**
         * Runs the sources one after another and prints each one's report, a failure as its one `FAILED` line while
         * the others still run. Returns the exit code: non-zero when every source failed.
         */
        protected async runSources(
            selected: readonly LedgerSource[],
            run: (source: LedgerSourceShape) => Promise<LedgerSyncReport>,
        ) {
            let failed = 0;
            for (const source of selected) {
                try {
                    // Resolved here, inside the source's own failure line: a sign-in or key it cannot resolve fails it alone.
                    const report = await run(this.container.resolve(source));
                    for (const line of report.lines) {
                        this.context.stdout.write(`${source.name}: ${line}\n`);
                    }
                    for (const gap of report.gaps ?? []) {
                        this.context.stdout.write(`${source.name}: NOT SYNCED: ${gap}\n`);
                    }
                } catch (error) {
                    failed++;
                    const message = error instanceof Error ? error.message : String(error);
                    this.context.stdout.write(`${source.name}: FAILED: ${firstLine(message)}\n`);
                }
            }
            return failed === selected.length ? 1 : 0;
        }
    }

    class LedgerSyncCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'sync']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Bring everything new from the sources into the ledger',
            details:
                'Reads each source from where the ledger stops in it and stores what is new, as new items. ' +
                `Without a source, syncs all of them: ${sourceNames.join(', ')}. One line per source; a source ` +
                'that fails (no sign-in, no key, an app missing) says so in its line and the others still sync. ' +
                'Exits non-zero when the one source asked for fails, or when every source does.',
            examples: syncExamples,
        });

        source = Option.String({ required: false });

        protected async run() {
            let selected = sources;
            if (this.source) {
                const name = this.source;
                if (!this.checkOneOf(sourceNames, name, `Cannot sync "${name}"`)) {
                    return 1;
                }
                selected = sources.filter(source => source.name === name);
            }
            return await this.runSources(selected, source => source.sync(this.now()));
        }
    }

    class LedgerRefilterCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'refilter']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description:
                "Judge the new items anew by what their source filters out, as after changing a source's filter",
            details:
                "Reads again what each source's filter judges by (for mail: sender, recipients, subject, labels; never " +
                'the content) for its items still new, and marks those it filters now processed and told, `filtered`. ' +
                'Items already processed keep their outcome. Without a source, runs every source that filters: ' +
                `${refilterNames.join(', ') || 'none here'}.`,
            examples: refilterNames[0]
                ? [['After changing the Gmail filter', `${PREFIX} refilter ${refilterNames[0]}`]]
                : [],
        });

        source = Option.String({ required: false });

        protected async run() {
            let selected = refilterSources;
            if (this.source) {
                const name = this.source;
                if (!this.checkOneOf(refilterNames, name, `Cannot refilter "${name}"`)) {
                    return 1;
                }
                selected = refilterSources.filter(source => source.name === name);
            }
            if (selected.length === 0) {
                this.context.stderr.write('No source of this ledger filters what it brings in.\n');
                return 1;
            }
            return await this.runSources(selected, source => {
                const report = source.refilter?.(this.now());
                assert(report, 'a source defined with refilters: true has refilter');
                return report;
            });
        }
    }

    class LedgerStatusCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'status']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Count new, untold and triage items per source and place',
            details:
                'new: not processed yet. untold: processed, not yet brought up with the person. triage: mail awaiting ' +
                "the person's decision. Places with none of them are left out.",
        });

        protected run() {
            const rows = this.items.countStatus(countedWhole);
            if (rows.length === 0) {
                this.context.stdout.write('Nothing new, untold or in triage.\n');
                return 0;
            }

            this.context.stdout.write(formatTsvLine(['source', 'place', 'id', 'new', 'untold', 'triage']));
            for (const row of rows) {
                this.context.stdout.write(
                    formatTsvLine([row.source, row.placeName, row.place, row.new, row.untold, row.triage]),
                );
            }
            const totals = [
                sumOver(rows, row => row.new),
                sumOver(rows, row => row.untold),
                sumOver(rows, row => row.triage),
            ];
            this.context.stdout.write(formatTsvLine(['total', '', '', ...totals]));
            return 0;
        }
    }

    class LedgerListCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'list']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'List items, oldest first, one line each',
            details:
                'Each line: id, source, place, place id, author, time, title, link, outcome, outcome link ' +
                '(tab-separated; the last two empty while the item is new). The place is its readable name (a mail ' +
                "thread's subject, a chat's name); the place id is what a source's own command reads it by (a Gmail " +
                'thread id, a WhatsApp chat JID, a channel id). Items that led to the same issue or comment ' +
                'share their outcome link. The title is a first line at most; read the item itself from its source ' +
                '(its link).',
            examples: [
                ['What is new', `${PREFIX} list --new`],
                ['New in one channel', `${PREFIX} list --new --place general`],
                ["The person's own new messages", `${PREFIX} list --new --author me`],
                ['Processed but not told', `${PREFIX} list --untold`],
                [
                    'What led to nothing since 1 December, by words of its title, place or author',
                    `${PREFIX} list --outcome nothing --since 2026-12-01 --search "price sheet"`,
                ],
            ],
        });

        isNew = Option.Boolean('--new', false, { description: 'Only items not processed yet' });
        untold = Option.Boolean('--untold', false, { description: 'Only processed items not brought up yet' });
        triage = Option.Boolean('--triage', false, { description: "Only mail awaiting the person's decision" });
        source = Option.String('--source', { description: `One of ${filterSources.join(', ')}` });
        place = Option.String('--place', { description: 'A place id or name (#channel)' });
        author = Option.String('--author', { description: 'By this author, as listed (me: the person themselves)' });
        since = Option.String('--since', { description: 'Happened on or after this date or time (2026-12-10)' });
        matter = Option.String('--matter', { description: 'Linked to this matter (its URL)' });
        outcome = Option.String('--outcome', {
            description: `Processed with this outcome: ${LEDGER_OUTCOMES.join(' | ')}`,
        });
        search = Option.String('--search', {
            description: 'Every word of it in the title, place name or author, case aside (pilot price)',
        });
        limit = Option.String('--limit', String(DEFAULT_LIMIT), { description: `At most (default ${DEFAULT_LIMIT})` });

        protected run() {
            const states = (
                [
                    ['new', this.isNew],
                    ['untold', this.untold],
                    ['triage', this.triage],
                ] as const
            ).filter(([, set]) => set);
            if (states.length > 1) {
                this.context.stderr.write('Use one of --new, --untold, --triage\n');
                return 1;
            }
            const state: LedgerItemState | undefined = states[0]?.[0];

            const source = this.source;
            if (source !== undefined && !this.checkOneOf(filterSources, source, `Unknown --source "${source}"`)) {
                return 1;
            }

            const outcome = this.outcome;
            if (outcome !== undefined && !this.checkOneOf(LEDGER_OUTCOMES, outcome, `Unknown --outcome "${outcome}"`)) {
                return 1;
            }

            const since = this.since ? parseSince(this.since) : undefined;
            if (since === null) {
                this.context.stderr.write(`Invalid --since "${this.since}": a date (2026-12-10) or ISO time\n`);
                return 1;
            }

            const limit = Number(this.limit);
            if (!Number.isSafeInteger(limit) || limit <= 0) {
                this.context.stderr.write(`Invalid --limit "${this.limit}": a positive integer\n`);
                return 1;
            }

            const { items, total } = this.items.list({
                state,
                source,
                place: this.place,
                author: this.author,
                since,
                matter: this.matter,
                outcome,
                search: this.search,
                limit,
            });
            if (items.length === 0) {
                this.context.stdout.write('No items.\n');
                return 0;
            }

            for (const item of items) {
                this.context.stdout.write(formatItemLine(item));
            }
            if (total > items.length) {
                this.context.stdout.write(`… and ${total - items.length} more (raise --limit or narrow the filter)\n`);
            }
            return 0;
        }
    }

    class LedgerShowCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'show']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Show one item: where it is, its state and the matters it is linked to',
        });

        id = Option.String();

        protected run() {
            const ids = this.parseExistingIds([this.id]);
            const found = ids?.[0] == null ? null : this.items.get(ids[0]);
            if (!found) {
                return 1;
            }

            const { item, matters } = found;
            const fields: [string, string | null][] = [
                ['id', String(item.id)],
                ['source', `${item.source} ${item.sourceId}`],
                ['place', `${item.placeName} (${item.place})${item.thread ? `, thread ${item.thread}` : ''}`],
                ['author', item.author],
                ['time', formatLedgerTime(item.happenedAt)],
                ['title', item.title],
                ['link', item.link],
                ['synced', formatLedgerTime(item.syncedAt)],
                ['processed', item.processedAt ? formatLedgerTime(item.processedAt) : 'no (new)'],
                ['outcome', item.outcome],
                ['outcome link', item.outcomeLink],
                ['told', item.toldAt ? formatLedgerTime(item.toldAt) : 'no'],
                ['matters', matters.length > 0 ? matters.join(' ') : null],
            ];
            for (const [label, value] of fields) {
                if (value != null) {
                    this.context.stdout.write(`${label}: ${value}\n`);
                }
            }
            return 0;
        }
    }

    class LedgerMarkCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'mark']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Mark items processed, with what they led to',
            details:
                'Run it after acting on the items, never before: an item left new comes back in the next run. ' +
                'Marking again replaces the outcome and, without --told, makes the item untold again: judged anew, it ' +
                'has something to bring up. --told also marks them told, when there is nothing to bring up. ' +
                'Instead of ids, --place and/or --author with --through marks a whole stretch at once: every new ' +
                'item they match, as `list` orders them, up to and including the --through item, which they must ' +
                'match too; items already processed keep their outcome. A stretch leaves thread replies new: ' +
                'reading a channel shows none of them, so each is read and marked by its id.',
            examples: [
                ['A message became a task', `${PREFIX} mark 12 --outcome task --link https://tracker.example/task/42`],
                ['Nothing to do, nothing to tell', `${PREFIX} mark 13 14 15 --outcome nothing --told`],
                [
                    "A channel's new messages up to item 840, read and needing nothing",
                    `${PREFIX} mark --place alerts --through 840 --outcome nothing --told`,
                ],
                [
                    "The person's own new messages up to item 912",
                    `${PREFIX} mark --author me --through 912 --outcome nothing --told`,
                ],
            ],
        });

        ids = Option.Rest();
        outcome = Option.String('--outcome', { required: true, description: AGENT_OUTCOMES.join(' | ') });
        link = Option.String('--link', { description: 'The issue, task or comment it led to' });
        told = Option.Boolean('--told', false, { description: 'Also mark them told' });
        place = Option.String('--place', {
            description: 'Instead of ids: the new items of this place (with --through)',
        });
        author = Option.String('--author', {
            description: 'Instead of ids: the new items by this author (with --through)',
        });
        source = Option.String('--source', {
            description: `Narrows --place or --author to one of ${filterSources.join(', ')}`,
        });
        through = Option.String('--through', {
            description: 'With --place or --author: up to and including this item',
        });

        protected run() {
            const outcome = this.outcome;
            if (!this.checkOneOf(AGENT_OUTCOMES, outcome, `Invalid --outcome "${outcome}"`)) {
                return 1;
            }
            const result = { outcome, outcomeLink: this.link ?? null, told: this.told, at: this.now() };
            const told = this.told ? ', told' : '';

            const isStretch = [this.place, this.author, this.source, this.through].some(value => value !== undefined);
            if (!isStretch) {
                if (this.ids.length === 0) {
                    this.context.stderr.write('Give the item ids, or --place or --author with --through\n');
                    return 1;
                }
                const ids = this.parseExistingIds(this.ids);
                if (!ids) {
                    return 1;
                }
                this.items.markProcessed(ids, result);
                this.context.stdout.write(`Marked ${ids.length} processed: ${outcome}${told}\n`);
                return 0;
            }

            if (this.ids.length > 0) {
                this.context.stderr.write('Give either item ids or --place/--author with --through, not both\n');
                return 1;
            }
            if ((this.place === undefined && this.author === undefined) || this.through === undefined) {
                this.context.stderr.write(
                    'A stretch needs --place or --author, and --through: the last item read. Nothing was changed.\n',
                );
                return 1;
            }
            const source = this.source;
            if (source !== undefined && !this.checkOneOf(filterSources, source, `Unknown --source "${source}"`)) {
                return 1;
            }
            const throughId = this.parseExistingIds([this.through])?.[0];
            const through = throughId === undefined ? null : this.items.get(throughId)?.item;
            if (!through) {
                return 1;
            }
            const stretch = { source, place: this.place, author: this.author };
            if (!this.items.isInStretch(stretch, through.id)) {
                this.context.stderr.write(
                    `Item ${through.id} is not in this stretch: --through must be an item the same --source, --place ` +
                        'and --author list, and not a thread reply (mark that by its id). Nothing was changed.\n',
                );
                return 1;
            }

            const marked = this.items.markStretchProcessed({ ...stretch, through }, result);
            this.context.stdout.write(`Marked ${marked} processed: ${outcome}${told}\n`);
            return 0;
        }
    }

    class LedgerToldCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'told']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Mark items told: brought up with the person in this session',
            details: 'Only bringing it up counts: that the person may have read it in the source does not.',
        });

        ids = Option.Rest({ required: 1 });

        protected run() {
            const ids = this.parseExistingIds(this.ids);
            if (!ids) {
                return 1;
            }

            this.items.markTold(ids, this.now());
            this.context.stdout.write(`Marked ${ids.length} told\n`);
            return 0;
        }
    }

    class LedgerLinkCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'link']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Link items to a matter they belong to',
            examples: [['Link to a matter', `${PREFIX} link 12 13 --matter https://docs.example/doc/pilot`]],
        });

        ids = Option.Rest({ required: 1 });
        matter = Option.String('--matter', { required: true, description: "The matter's URL" });

        protected run() {
            const ids = this.parseExistingIds(this.ids);
            if (!ids) {
                return 1;
            }

            this.items.link({ ids, matter: this.matter, at: this.now() });
            this.context.stdout.write(`Linked ${ids.length} to ${this.matter}\n`);
            return 0;
        }
    }

    class LedgerUnlinkCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'unlink']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Remove the links of items to a matter they do not belong to',
            examples: [['Undo a wrong link', `${PREFIX} unlink 12 --matter https://docs.example/doc/pilot`]],
        });

        ids = Option.Rest({ required: 1 });
        matter = Option.String('--matter', { required: true, description: "The matter's URL, as linked" });

        protected run() {
            const ids = this.parseExistingIds(this.ids);
            if (!ids) {
                return 1;
            }

            const removed = this.items.unlink(ids, this.matter);
            this.context.stdout.write(`Unlinked ${removed} of ${ids.length} from ${this.matter}\n`);
            return 0;
        }
    }

    class LedgerNoteCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'note']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Record something the agent did, for the person to be told',
            details:
                'An issue created, a comment added, an issue closed: nothing notifies the person of what the agent ' +
                'did as them, so it waits in the ledger as processed and untold, its --link also its outcome link. ' +
                'Recording the same --link twice keeps the first.',
            examples: [
                [
                    'An issue the agent created',
                    `${PREFIX} note "Created OPS-123 Review the amendment" --outcome task --link https://tracker.example/task/123`,
                ],
            ],
        });

        title = Option.String();
        link = Option.String('--link', { description: 'Where it can be seen' });
        outcome = Option.String('--outcome', { description: AGENT_OUTCOMES.join(' | ') });

        protected run() {
            const outcome = this.outcome;
            if (outcome !== undefined && !this.checkOneOf(AGENT_OUTCOMES, outcome, `Invalid --outcome "${outcome}"`)) {
                return 1;
            }

            const now = this.now();
            const { item, created } = this.items.record({
                source: AGENT_SOURCE,
                // The link names the action, so recording it again finds the first record.
                sourceId: this.link ?? randomUUID(),
                place: AGENT_SOURCE,
                placeName: AGENT_SOURCE,
                title: this.title,
                link: this.link ?? null,
                happenedAt: now,
                syncedAt: now,
                processedAt: now,
                outcome: outcome ?? null,
                // What it led to is where it can be seen, so it lists beside the items that led there too.
                outcomeLink: this.link ?? null,
            });
            this.context.stdout.write(created ? formatItemLine(item) : `Already recorded: ${formatItemLine(item)}`);
            return 0;
        }
    }

    class LedgerDeferCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'defer']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Put items off until a day, when `expire` deals with them',
            details:
                `From the day --until names, or --days after the day the item happened, \`${PREFIX} expire\` deals with it: ` +
                `--then ${REVIEW} (the default) returns it to the queue as new, its matters kept. ` +
                (handlers.length > 0
                    ? 'Any other --then is done without the agent; repeat it for several, done in order. '
                    : '') +
                handlers.map(handler => describeActions(handler)).join('') +
                `Deferring does not mark an item processed: \`${PREFIX} mark\` it too, or it stays in the queue ` +
                'meanwhile. Deferring it again replaces the day, the note and the actions. Prints one line per item: ' +
                'id, day, actions, title (tab-separated).',
            examples: [
                [
                    'A question to come back to',
                    `${PREFIX} defer 12 --until 2027-01-10 --note "has the supplier answered?"`,
                ],
                [
                    'A week after each happened',
                    `${PREFIX} defer 13 14 --days 7 ${(actionUsages.length > 0 ? actionUsages : [REVIEW])
                        .slice(0, 2)
                        .map(usage => `--then ${usage}`)
                        .join(' ')}`,
                ],
            ],
        });

        ids = Option.Rest({ required: 1 });
        until = Option.String('--until', { description: 'From the start of this day on (2027-01-10)' });
        days = Option.String('--days', {
            description: 'Instead of --until: from the start of the day this many days after the item happened',
        });
        actions = Option.Array('--then', [], {
            description: `${[...actionUsages, REVIEW].join(' | ')} (default ${REVIEW}); repeatable`,
        });
        note = Option.String('--note', { description: 'What to look at when it comes back' });

        protected async run() {
            let actions = this.actions.map(parseDeferralAction);
            if (actions.some(action => action.name === REVIEW)) {
                if (actions.length > 1 || actions[0]?.argument != null) {
                    this.context.stderr.write(`--then ${REVIEW} goes alone and takes no argument\n`);
                    return 1;
                }
                actions = [];
            }
            if ((this.until === undefined) === (this.days === undefined)) {
                this.context.stderr.write('Give either --until or --days\n');
                return 1;
            }
            const day = this.until === undefined ? undefined : this.parseDay('--until', this.until);
            if (day === null) {
                return 1;
            }
            const days = Number(this.days);
            if (!day && (!Number.isSafeInteger(days) || days <= 0)) {
                this.context.stderr.write(`Invalid --days "${this.days}": a positive integer\n`);
                return 1;
            }
            const itemIds = this.parseExistingIds(this.ids);
            if (!itemIds) {
                return 1;
            }

            // Everything is checked before anything is written, here or by a handler.
            const deferred: { item: LedgerItem; until: Date }[] = [];
            for (const id of new Set(itemIds)) {
                const item = this.items.get(id)?.item;
                assert(item, 'an id just checked names an item');
                const handler = findHandler(item);
                const problem = checkDeferralActions(handler, actions);
                if (problem) {
                    const usages = [...(handler ? formatActionUsages(handler) : []), REVIEW];
                    this.context.stderr.write(
                        `Cannot defer item ${id} (${item.source}): ${problem}. It takes --then ${usages.join(' | ')}. ` +
                            'Nothing was changed.\n',
                    );
                    return 1;
                }
                const until = day ?? startOfDayAfter(item.happenedAt, days);
                if (Number.isNaN(until.getTime())) {
                    this.context.stderr.write(`Invalid --days "${this.days}": too many. Nothing was changed.\n`);
                    return 1;
                }
                deferred.push({ item, until });
            }

            // Resolved for all of them first, so a handler that cannot sign in fails before the first item is written.
            const handled = deferred.map(entry => ({ ...entry, itemHandler: this.resolveHandler(entry.item) }));
            for (const { item, until, itemHandler } of handled) {
                // Shown first: actions stored without the sign the person sees them by would not be done anyway.
                await itemHandler?.showPlan?.(item, actions);
                this.deferrals.defer({ itemId: item.id, until, note: this.note ?? null, actions, at: this.now() });
                this.context.stdout.write(
                    formatTsvLine([item.id, formatLedgerDay(until), formatDeferralActions(actions), item.title]),
                );
            }
            return 0;
        }
    }

    class LedgerDeferredCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'deferred']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'List what is deferred, the soonest first, one line each',
            details:
                'Each line: id, day, actions, source, title, note (tab-separated). Whether the actions are done is decided on that day: ' +
                `\`${PREFIX} expire --dry-run --on <day>\` says what it would be now.`,
        });

        protected run() {
            const open = this.deferrals.listOpen();
            if (open.length === 0) {
                this.context.stdout.write('Nothing is deferred.\n');
                return 0;
            }
            for (const { item, until, actions, note } of open) {
                this.context.stdout.write(
                    formatTsvLine([
                        item.id,
                        formatLedgerDay(until),
                        formatDeferralActions(actions),
                        item.source,
                        item.title,
                        note ?? '',
                    ]),
                );
            }
            return 0;
        }
    }

    class LedgerExpireCommand extends LedgerCommand {
        static override paths = [[PREFIX, 'expire']];
        static override usage = Command.Usage({
            category: 'Ledger',
            description: 'Deal with the deferred items whose day has come',
            details:
                'Run it before reading the queue. ' +
                (handlers.length > 0
                    ? 'Each item is judged as it is now, not as it was when deferred: `done` means its actions were ' +
                      `done, \`gone\` that nothing was left to act on, and with \`${REVIEW}\` the item is back in the ` +
                      'queue as new. '
                    : `Every item goes back to the queue as new (\`${REVIEW}\`). `) +
                'Prints one line per item: id, what became of it, its actions, why, title, note (tab-separated). An item that fails is ' +
                'printed as FAILED and stays deferred for the next run, the others go on, and the command exits 1.',
            examples: [
                ['Before reading the queue', `${PREFIX} expire`],
                ['What it would do on a day to come, changing nothing', `${PREFIX} expire --dry-run --on 2027-01-10`],
            ],
        });

        dryRun = Option.Boolean('--dry-run', false, { description: 'Print what it would do and change nothing' });
        on = Option.String('--on', { description: 'With --dry-run: as if it were this day (2027-01-10)' });

        protected async run() {
            if (this.on !== undefined && !this.dryRun) {
                this.context.stderr.write('--on goes only with --dry-run\n');
                return 1;
            }
            const at = this.on === undefined ? this.now() : this.parseDay('--on', this.on);
            if (!at) {
                return 1;
            }

            let failed = 0;
            for (const deferral of this.deferrals.listExpired(at)) {
                let result: string;
                let reason: string;
                try {
                    ({ result, reason } = await this.expire(deferral, at));
                } catch (error) {
                    failed++;
                    result = 'FAILED';
                    reason = firstLine(error instanceof Error ? error.message : String(error));
                }
                const { item, actions, note } = deferral;
                this.context.stdout.write(
                    formatTsvLine([item.id, result, formatDeferralActions(actions), reason, item.title, note ?? '']),
                );
            }
            return failed > 0 ? 1 : 0;
        }

        /** Decides what becomes of an expired item and, unless this is a dry run, does it and closes the deferral. */
        private async expire(deferral: LedgerDeferral, at: Date): Promise<LedgerExpiry> {
            const itemHandler = this.resolveHandler(deferral.item);
            const expiry = await this.decide(deferral, itemHandler);
            if (!this.dryRun) {
                if (expiry.result === 'done') {
                    await itemHandler?.perform(deferral);
                } else {
                    await itemHandler?.showPlan?.(deferral.item, []);
                }
                this.deferrals.finish({ id: deferral.id, result: expiry.result, at });
            }
            return expiry;
        }

        private async decide(
            deferral: LedgerDeferral,
            itemHandler: LedgerDeferralHandlerShape | undefined,
        ): Promise<LedgerExpiry> {
            if (!itemHandler) {
                return { result: REVIEW, reason: 'nothing handles it' };
            }
            // Stored by an earlier version of the handler, which may have known other actions.
            const problem = checkDeferralActions(findHandler(deferral.item), deferral.actions);
            if (problem) {
                return { result: REVIEW, reason: problem };
            }
            const { result, reason } = await itemHandler.decide(deferral);
            if (result !== 'gone' && deferral.actions.length === 0) {
                return { result: REVIEW, reason: 'deferred for review' };
            }
            return { result: result === 'act' ? 'done' : result, reason };
        }
    }

    return [
        LedgerSyncCommand,
        LedgerRefilterCommand,
        LedgerStatusCommand,
        LedgerListCommand,
        LedgerShowCommand,
        LedgerMarkCommand,
        LedgerToldCommand,
        LedgerLinkCommand,
        LedgerUnlinkCommand,
        LedgerNoteCommand,
        LedgerDeferCommand,
        LedgerDeferredCommand,
        LedgerExpireCommand,
    ];

    function findHandler(item: LedgerItem): LedgerDeferralHandler | undefined {
        return handlers.find(handler => handler.source === item.source);
    }
}

/** What becomes of an expired item, and why. */
interface LedgerExpiry {
    result: LedgerFinishParams['result'];
    reason: string;
}

/** How each action of a handler is typed after `--then`. */
function formatActionUsages(handler: LedgerDeferralHandler): string[] {
    return Object.entries(handler.actions).map(([name, type]) => formatActionUsage(name, type));
}

/** What each action of a handler does, as a sentence of the help of `defer`. */
function describeActions(handler: LedgerDeferralHandler): string {
    const actions = Object.entries(handler.actions).map(
        ([name, type]) => `${formatActionUsage(name, type)}: ${type.description}`,
    );
    return `For ${handler.source}: ${actions.join('; ')}. `;
}

/** An item as one tab-separated line of `list`, its time on the Mac's clock. */
function formatItemLine(item: LedgerItem): string {
    return formatTsvLine([
        item.id,
        item.source,
        item.placeName,
        item.place,
        item.author ?? '',
        formatLedgerTime(item.happenedAt),
        item.title,
        item.link ?? '',
        item.outcome ?? '',
        item.outcomeLink ?? '',
    ]);
}

/** The start of the local day `days` calendar days after the one `date` falls on. */
function startOfDayAfter(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** A time as `list` and `show` print it, on the Mac's clock. */
function formatLedgerTime(date: Date): string {
    return formatLocalDateTime(date.getTime());
}

/** A time's day on the Mac's clock, as `defer` takes it. */
function formatLedgerDay(date: Date): string {
    return formatLedgerTime(date).slice(0, '2027-01-10'.length);
}

/** A date alone is the start of that day on the Mac's clock; anything else is read as an ISO time. */
function parseSince(value: string): Date | null {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
