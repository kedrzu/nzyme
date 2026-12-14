import type { calendar_v3 } from '@googleapis/calendar';
import { calendar } from '@googleapis/calendar';

import { authorizeGoogleAccount } from '@nzyme/google-auth/authorizeGoogleAccount.js';
import type { GoogleAuthShape } from '@nzyme/google-auth/defineGoogleAuth.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';
import { commandLine } from '@nzyme/google-auth/utils/commandLine.js';

/** The second argument of every Calendar API call. */
export interface CalendarCallOptions {
    /** The fake's root in tests, unset (Google's) otherwise. */
    rootUrl: string | undefined;
}

/** The Calendar API authorised as one account. */
export interface CalendarClient {
    email: string;
    calendar: calendar_v3.Calendar;
    /** Pass to every call: `calendar.events.list({ calendarId }, call)`. */
    call: CalendarCallOptions;
}

/** Params of {@link createCalendarClient}. */
export interface CreateCalendarClientParams {
    /** The set's auth, resolved from `params.auth`. */
    auth: GoogleAuthShape;
    /** The params the Calendar commands are defined with. */
    params: GoogleCommandParams;
    /** The CLI binary, so the sign-in command in errors can be run as is. */
    binaryName: string;
    /** The account to act as (`--account`); unset picks the only usable one. */
    account: string | undefined;
}

/**
 * Authorises the account a command acts on (`--account`, or the only usable one) and returns the API
 * client with the call options every request needs.
 */
export async function createCalendarClient({
    auth,
    params,
    binaryName,
    account,
}: CreateCalendarClientParams): Promise<CalendarClient> {
    const { email, client } = await authorizeGoogleAccount({
        auth,
        service: params.service,
        account,
        signInCommand: commandLine(binaryName, params.prefix, 'auth'),
    });

    return {
        email,
        calendar: calendar({ version: 'v3', auth: client }),
        call: { rootUrl: auth.endpoints.apiRootUrl },
    };
}
