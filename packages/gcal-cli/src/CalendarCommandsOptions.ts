import type { GoogleAuthOptions } from '@nzyme/google-auth/GoogleAuthOptions.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';

import type { CalendarPeople } from './CalendarPeople.js';

/** Options of {@link defineCalendarCommands}. */
export interface CalendarCommandsOptions {
    /** The command path prefix, space-separated. Default `calendar`. */
    prefix?: string;
    /**
     * The secrets provider, the declared token secret, the OAuth client provider, and the accounts the
     * project may use.
     */
    auth: GoogleAuthOptions;
    /**
     * The project's service listing people's private calendars, working hours and time zones. Registers
     * `slots` and `timezone`, which need it; without it neither exists.
     */
    people?: Injectable<CalendarPeople>;
}

/** What the commands reading the people list are defined with. */
export interface CalendarPeopleCommandParams extends GoogleCommandParams {
    people: Injectable<CalendarPeople>;
}
