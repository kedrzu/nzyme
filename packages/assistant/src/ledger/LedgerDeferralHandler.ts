import { CommandScope } from '@nzyme/cli-core/Command.js';
import type { Dependencies, Service, ServiceSetup } from '@nzyme/ioc/Service.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type { LedgerDeferral } from './LedgerDeferrals.js';
import type { LedgerItem } from './ledgerSchema.js';

/**
 * What `ledger expire` can do with a deferred item without the agent, defined with
 * {@link defineLedgerDeferralHandler}: a service resolved only once a command meets an item it covers, and one
 * instance for that whole command, so it may cache what it reads.
 */
export interface LedgerDeferralHandler extends Service<LedgerDeferralHandlerShape> {
    /** The actions `ledger defer --then` takes besides `review`, each with what it does, as `--help` prints it. */
    readonly actions: Readonly<Record<string, string>>;
    /** Whether the handler acts on the item. One it does not cover takes only `review`. */
    readonly covers: (item: LedgerItem) => boolean;
}

/** A handler as the commands run it, only ever with items it covers. */
export interface LedgerDeferralHandlerShape<TAction extends string = string> {
    /**
     * Records the action chosen for an item being deferred where the person can see and change it (a label on the
     * mail), in place of an earlier one; `null`, for `review`, clears it. Runs before the deferral is stored.
     */
    choose(item: LedgerItem, action: TAction | null): Promise<void>;
    /**
     * Decides what becomes of an expired item from its state now, since the person may have changed or removed the
     * action meanwhile. Changes nothing: a dry run only decides.
     */
    decide(deferral: LedgerDeferral): Promise<LedgerExpiryDecision<TAction>>;
    /** Does the action just decided. When it throws, the item stays deferred and is decided anew at the next run. */
    perform(deferral: LedgerDeferral, action: TAction): Promise<void>;
}

/** What becomes of an expired item. */
export interface LedgerExpiryDecision<TAction extends string = string> {
    /** An action to perform, `review` to return the item to the queue, or `gone` when nothing is left to act on. */
    result: TAction | 'review' | 'gone';
    /** Why, in a few words, as `expire` prints it. */
    reason: string;
}

/** Options of {@link defineLedgerDeferralHandler}. */
export interface LedgerDeferralHandlerOptions<TAction extends string, TDeps extends Dependencies> {
    /** The service's name, for the container's errors. */
    name: string;
    /** The handler's actions, each with what it does; never `review` or `gone`. */
    actions: Readonly<Record<TAction, string>>;
    /** Whether the handler acts on the item, from the item alone: asked before the handler is resolved. */
    covers: (item: LedgerItem) => boolean;
    /** What the handler needs, such as the client it acts through. */
    deps: TDeps;
    setup: ServiceSetup<TDeps, LedgerDeferralHandlerShape<NoInfer<TAction>>>;
}

/**
 * Defines what `ledger expire` can do with deferred items: a service scoped to the command, its dependencies resolved
 * when the command first meets an item it covers.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLedgerDeferralHandler<TAction extends string, TDeps extends Dependencies>(
    options: LedgerDeferralHandlerOptions<TAction, TDeps>,
): LedgerDeferralHandler {
    const service = defineService<LedgerDeferralHandlerShape, LedgerDeferralHandlerShape, TDeps>({
        name: options.name,
        scope: CommandScope,
        deps: options.deps,
        setup: options.setup,
    });
    return Object.assign(service, { actions: options.actions, covers: options.covers });
}
