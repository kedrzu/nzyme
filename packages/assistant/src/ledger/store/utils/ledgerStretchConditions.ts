import type { SQL } from 'drizzle-orm';
import { isNull } from 'drizzle-orm';

import type { LedgerDb } from '../../openLedgerDatabase.js';
import { ledgerItems } from '../../ledgerSchema.js';
import type { LedgerStretch } from '../LedgerStoreTypes.js';
import { buildLedgerItemConditions } from './buildLedgerItemConditions.js';

/** The conditions an item a stretch mark takes in meets: the filter's, and not a thread reply. */
export function ledgerStretchConditions(db: LedgerDb, stretch: LedgerStretch): SQL[] {
    return [...buildLedgerItemConditions(db, stretch), isNull(ledgerItems.thread)];
}
