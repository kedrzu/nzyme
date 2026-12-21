import type { LedgerDeferralActionType, LedgerDeferralHandler } from '../LedgerDeferralHandler.js';
import type { LedgerDeferralAction } from '../ledgerSchema.js';

/** What `--then` takes with or without a handler: the item goes back to the queue, which is stored as no actions. */
export const REVIEW = 'review';

/**
 * An action as `--then` takes it, `label:Old` or `archive`: split at the first `:`, so an argument may hold more.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseDeferralAction(value: string): LedgerDeferralAction {
    const colon = value.indexOf(':');
    return colon < 0
        ? { name: value.trim(), argument: null }
        : { name: value.slice(0, colon).trim(), argument: value.slice(colon + 1).trim() };
}

/**
 * Actions as the commands print them, `label:Old, archive`; none is `review`.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatDeferralActions(actions: readonly LedgerDeferralAction[]): string {
    return actions.map(({ name, argument }) => (argument == null ? name : `${name}:${argument}`)).join(', ') || REVIEW;
}

/**
 * How an action is typed, `label:<label>`.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatActionUsage(name: string, { argument }: LedgerDeferralActionType): string {
    return argument == null ? name : `${name}:<${argument}>`;
}

/**
 * Why the handler cannot be given these actions, `undefined` when it can: it does not know one, or one lacks its
 * argument or has one it does not take. What the argument says is the handler's matter, once it acts.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function checkDeferralActions(
    handler: LedgerDeferralHandler | undefined,
    actions: readonly LedgerDeferralAction[],
): string | undefined {
    for (const { name, argument } of actions) {
        if (!handler) {
            return 'nothing handles it';
        }
        const type = Object.hasOwn(handler.actions, name) ? handler.actions[name] : undefined;
        if (!type) {
            return `unknown action "${name}"`;
        }
        if (type.argument == null && argument != null) {
            return `"${name}" takes no argument`;
        }
        if (type.argument != null && !argument) {
            return `"${name}" needs an argument`;
        }
    }
    return undefined;
}
