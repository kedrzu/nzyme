import type { LedgerProcessingResult } from '../LedgerStoreTypes.js';

/** The columns marking items processed with the result; `toldAt` only when they are told too. */
export function ledgerProcessedValues(result: LedgerProcessingResult) {
    return {
        processedAt: result.at,
        outcome: result.outcome,
        outcomeLink: result.outcomeLink,
        ...(result.told ? { toldAt: result.at } : {}),
    };
}
