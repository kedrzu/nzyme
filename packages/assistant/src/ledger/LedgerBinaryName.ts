import { defineInterface } from '@nzyme/ioc/Interface.js';

/**
 * The binary the ledger commands run in (`openspace`), bound by `defineLedgerCommands` in every command's container:
 * a source names its sign-in command with it (`openspace gmail auth`).
 */
export const LedgerBinaryName = defineInterface<string>({ name: 'LedgerBinaryName' });
