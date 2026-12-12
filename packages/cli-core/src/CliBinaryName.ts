import { defineInterface } from '@nzyme/ioc/Interface.js';

/**
 * The name the CLI runs under (`openspace`, `nzyme`), bound by {@link Command} in every command's container, so a unit
 * a command resolves can name another command as the person types it (`openspace gmail auth`).
 */
export const CliBinaryName = defineInterface<string>({ name: 'CliBinaryName' });
