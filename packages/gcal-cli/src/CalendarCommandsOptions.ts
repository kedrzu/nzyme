import type { GoogleAuthOptions } from '@nzyme/google-auth/GoogleAuthOptions.js';

/** Options of {@link defineCalendarCommands}. */
export interface CalendarCommandsOptions {
    /** The command path prefix, space-separated. Default `calendar`. */
    prefix?: string;
    /**
     * The secrets provider, the declared token secret, the OAuth client provider, and the accounts the
     * project may use.
     */
    auth: GoogleAuthOptions;
}
