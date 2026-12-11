import type { Injectable } from '@nzyme/ioc/Injectable.js';
import { defineService } from '@nzyme/ioc/Service.js';

import { openLedgerDatabase } from './openLedgerDatabase.js';

/**
 * The `LedgerDatabase` service: the ledger at the path `path` resolves to, opened once per container (once per
 * command run). `defineLedgerCommands` defines its own; a consumer's code and tests use this one with the same path.
 * @__NO_SIDE_EFFECTS__
 */
export function defineLedgerDatabase(path: Injectable<string>) {
    return defineService({
        name: 'LedgerDatabase',
        deps: { path },
        setup: deps => openLedgerDatabase(deps.path),
    });
}
