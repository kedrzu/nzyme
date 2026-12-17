import { randomUUID } from 'node:crypto';

import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { sumOver } from '@nzyme/utils/array/sumOver.js';
import { assert } from '@nzyme/utils/assert.js';
import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import { LedgerClock } from './LedgerClock.js';
import type { LedgerItemState } from './LedgerItems.js';
import { LedgerItems } from './LedgerItems.js';
import type { LedgerItem, LedgerOutcome } from './ledgerSchema.js';
import { LEDGER_OUTCOMES } from './ledgerSchema.js';
import type { LedgerSource, LedgerSourceShape, LedgerSyncReport } from './LedgerSource.js';
import { firstLine } from './utils/firstLine.js';

/** Options of {@link defineLedgerCommands}. */
export interface LedgerCommandsOptions {
    /**
     * What `sync` reads, in the order it reads them (a long first import best last). Names must be unique. A source is
     * resolved only by the `sync` that reads it.
     */
    sources: readonly LedgerSource[];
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
 * `told`, `link` and `unlink`, and `note` for what the agent did itself. Output is one line per item, its title the
 * first line of its message (the whole of a short one), never the message itself: the agent reads that from the
 * source. Throws when two sources share a name or one is named `agent`.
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
    ];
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

/** A time as `list` and `show` print it, on the Mac's clock. */
function formatLedgerTime(date: Date): string {
    return formatLocalDateTime(date.getTime());
}

/** A date alone is the start of that day on the Mac's clock; anything else is read as an ISO time. */
function parseSince(value: string): Date | null {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
