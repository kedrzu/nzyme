import type { SQL } from 'drizzle-orm';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';

import { assertNever } from '@nzyme/utils/assertNever.js';

import { ledgerItems } from '../../ledgerSchema.js';
import type { LedgerItemState } from '../LedgerStoreTypes.js';

/** The condition an item in the state meets. */
export function ledgerItemStateCondition(state: LedgerItemState): SQL | undefined {
    switch (state) {
        case 'new':
            return isNull(ledgerItems.processedAt);
        case 'untold':
            return and(isNotNull(ledgerItems.processedAt), isNull(ledgerItems.toldAt));
        case 'triage':
            return eq(ledgerItems.outcome, 'triage');
        default:
            return assertNever(state);
    }
}
