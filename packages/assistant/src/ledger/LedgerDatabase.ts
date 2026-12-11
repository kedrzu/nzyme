import { CommandScope } from '@nzyme/cli-core/Command.js';
import { defineInterface } from '@nzyme/ioc/Interface.js';
import { defineService } from '@nzyme/ioc/Service.js';

import { openLedgerDatabase } from './openLedgerDatabase.js';

/**
 * The ledger file's path. `defineLedgerCommands` binds it to its `database` option in every command's container; a
 * consumer's own code or test binds it with `container.set(LedgerDatabasePath, path)`.
 */
export const LedgerDatabasePath = defineInterface<string>({ name: 'LedgerDatabasePath' });

/** The ledger at {@link LedgerDatabasePath}, opened once per command, as the sources and the commands use it. */
export const LedgerDatabase = defineService({
    name: 'LedgerDatabase',
    scope: CommandScope,
    deps: { path: LedgerDatabasePath },
    setup: deps => openLedgerDatabase(deps.path),
});
