import { CommandScope } from '@nzyme/cli-core/Command.js';
import type { Dependencies, Service, ServiceSetup } from '@nzyme/ioc/Service.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type { LedgerDeferral } from './LedgerDeferrals.js';
import type { LedgerDeferralAction, LedgerItem } from './ledgerSchema.js';

/** One action of a deferral handler, by its name in {@link LedgerDeferralHandler.actions}. */
export interface LedgerDeferralActionType {
    /** What it does, as `--help` prints it. */
    description: string;
    /** What its argument is, as `--help` prints it: `label` for `label:<label>`. Unset, it takes none. */
    argument?: string;
}

/**
 * What `ledger expire` can do with the deferred items of one source without the agent, defined with
 * {@link defineLedgerDeferralHandler}: a service resolved only once a command meets an item of that source, and one
 * instance for that whole command.
 */
export interface LedgerDeferralHandler extends Service<LedgerDeferralHandlerShape> {
    /** The source whose items it acts on. */
    readonly source: string;
    /** The actions `ledger defer --then` takes besides `review`, by name. */
    readonly actions: Readonly<Record<string, LedgerDeferralActionType>>;
}

/** A handler as the commands run it, only ever with items of its source and actions it declares. */
export interface LedgerDeferralHandlerShape {
    /**
     * Decides what becomes of an expired item from its state now. Changes nothing: a dry run only decides. An item with
     * no actions is asked about too, for `gone`; with any other answer it returns to the queue.
     */
    decide(deferral: LedgerDeferral): Promise<LedgerExpiryDecision>;
    /**
     * Does all the deferral's actions, in order. When it throws, the item stays deferred and all of them are done again
     * at the next run, so doing one twice must be safe.
     */
    perform(deferral: LedgerDeferral): Promise<void>;
    /**
     * Shows the person at the source that the item has actions planned (a label on the mail), or with none takes that
     * sign off. Runs before a deferral is stored, and before one closes without its actions done; the sign of a
     * deferral whose actions are done is {@link perform}'s to take off.
     */
    showPlan?(item: LedgerItem, actions: readonly LedgerDeferralAction[]): Promise<void>;
}

/** What becomes of an expired item. */
export interface LedgerExpiryDecision {
    /** `act` to do its actions, `review` to return it to the queue, or `gone` when nothing is left to act on. */
    result: 'act' | 'review' | 'gone';
    /** Why, in a few words, as `expire` prints it. */
    reason: string;
}

/** Options of {@link defineLedgerDeferralHandler}. */
export interface LedgerDeferralHandlerOptions<TDeps extends Dependencies> {
    /** The service's name, for the container's errors. */
    name: string;
    /** The source whose items it acts on; a ledger takes one handler per source. */
    source: string;
    /** The handler's actions by name; never `review`. */
    actions: Readonly<Record<string, LedgerDeferralActionType>>;
    /** What the handler needs, such as the client it acts through. */
    deps: TDeps;
    setup: ServiceSetup<TDeps, LedgerDeferralHandlerShape>;
}

/**
 * Defines what `ledger expire` can do with the deferred items of a source: a service scoped to the command, its
 * dependencies resolved when the command first meets such an item.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLedgerDeferralHandler<TDeps extends Dependencies>(
    options: LedgerDeferralHandlerOptions<TDeps>,
): LedgerDeferralHandler {
    const service = defineService<LedgerDeferralHandlerShape, LedgerDeferralHandlerShape, TDeps>({
        name: options.name,
        scope: CommandScope,
        deps: options.deps,
        setup: options.setup,
    });
    return Object.assign(service, { source: options.source, actions: options.actions });
}
