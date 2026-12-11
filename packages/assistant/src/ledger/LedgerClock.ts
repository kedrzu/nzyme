import { defineInterface } from '@nzyme/ioc/Interface.js';

/**
 * The time now, as the ledger commands record it: when a sync started, when an item was marked or told. The system
 * clock unless a test or an eval binds its own, `container.set(LedgerClock, () => fixedDate)`.
 */
export const LedgerClock = defineInterface<() => Date>({
    name: 'LedgerClock',
    default: () => () => new Date(),
});
