import type { LedgerOutcome } from '../ledgerSchema.js';

/**
 * The state an item is listed by: `new` until processed; `untold` once processed but not yet brought up with the
 * person; `triage` while a mail awaits the person's decision.
 */
export type LedgerItemState = 'new' | 'untold' | 'triage';

/** Which items `listLedgerItems` lists, all conditions together, and at most how many. */
export interface LedgerItemFilter {
    state?: LedgerItemState;
    /** A source's name, or `agent`. */
    source?: string;
    /** A place's id or its readable name, with or without the leading `#`. */
    place?: string;
    /** Items by this author, as the ledger names them (`me` for the person on WhatsApp). */
    author?: string;
    /** Items that happened at or after this time. */
    since?: Date;
    /** Items linked to this matter. */
    matter?: string;
    /** Items processed with this outcome. */
    outcome?: LedgerOutcome;
    /** Items whose title, place name or author contains every word of it, case aside (ASCII letters only). */
    search?: string;
    limit: number;
}

/** A source's place and how many of its items are in each state. */
export interface LedgerPlaceStatus {
    source: string;
    place: string;
    placeName: string;
    new: number;
    untold: number;
    triage: number;
}

/** What processing items led to, and whether they are told too because there is nothing to bring up. */
export interface LedgerProcessingResult {
    outcome: LedgerOutcome;
    outcomeLink: string | null;
    told: boolean;
    at: Date;
}

/** The items a stretch mark takes in: the source, place and author it names. */
export type LedgerStretch = Pick<LedgerItemFilter, 'source' | 'place' | 'author'>;
