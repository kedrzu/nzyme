import { CommandScope } from '@nzyme/cli-core/Command.js';
import type { Dependencies, Service, ServiceSetup } from '@nzyme/ioc/Service.js';
import { defineService } from '@nzyme/ioc/Service.js';

/**
 * Something `ledger sync` brings items in from — a mailbox, a chat app, a task tracker — defined with
 * {@link defineLedgerSource}: a service resolved per command, and only by the `sync` that reads it, so `status`,
 * `list` and `--help` never touch its sign-in or key. Its `name` is what its items' `source` and its `sync_state`
 * rows carry, so no two sources of a ledger share a name.
 */
export interface LedgerSource extends Service<LedgerSourceShape> {
    /** Whether `status` counts the source in one row rather than per place: its places are too many to list. */
    readonly countedWhole: boolean;
    /** Whether the source implements {@link LedgerSourceShape.refilter}, which `ledger refilter` runs. */
    readonly refilters: boolean;
}

/** A source as its `sync` runs it. */
export interface LedgerSourceShape {
    /**
     * Stores what is new since the last sync and reports it. A thrown error — or a dependency that fails to resolve —
     * is reported as the source's one failure line (the first line of its message), and the other sources still sync.
     * `now` is when the sync started: what `syncedAt` and cursors record.
     */
    sync(now: Date): Promise<LedgerSyncReport>;
    /**
     * Judges anew the source's items still new by what it filters out, marking those it would filter now processed and
     * told; items already processed are left as they are. Only a source defined with `refilters: true` has it.
     */
    refilter?(now: Date): Promise<LedgerSyncReport>;
}

/** What a source's sync reports, each line printed after the source's name. */
export interface LedgerSyncReport {
    /** What was brought in: `12 new items from 3 chats`. */
    lines: string[];
    /**
     * What could not be read and is missed until something changes: a chat not found, history the service no longer
     * keeps (a cursor older than its retention). Printed as `<name>: NOT SYNCED: <gap>`, after the lines.
     */
    gaps?: string[];
}

/** Options of {@link defineLedgerSource}. */
export interface LedgerSourceOptions<TDeps extends Dependencies> {
    /** Stored on every item and cursor of the source; never `agent`, which `note` uses. */
    name: string;
    /** Whether `status` counts the source in one row; `false` by default. */
    countedWhole?: boolean;
    /** Whether the source's `setup` returns a `refilter`; `false` by default. */
    refilters?: boolean;
    /** What the source needs: `LedgerItems` and `LedgerCursors` to store through, the client it reads through. */
    deps: TDeps;
    setup: ServiceSetup<TDeps, LedgerSourceShape>;
}

/**
 * Defines a ledger source: a service scoped to the command, its dependencies resolved when `sync` first reads it.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLedgerSource<TDeps extends Dependencies>(options: LedgerSourceOptions<TDeps>): LedgerSource {
    const service = defineService<LedgerSourceShape, LedgerSourceShape, TDeps>({
        name: options.name,
        scope: CommandScope,
        deps: options.deps,
        setup: options.setup,
    });
    return Object.assign(service, {
        countedWhole: options.countedWhole ?? false,
        refilters: options.refilters ?? false,
    });
}
