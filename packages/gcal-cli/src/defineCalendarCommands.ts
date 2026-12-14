import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { defineGoogleAccountsCommand } from '@nzyme/google-auth/defineGoogleAccountsCommand.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';
import { defineGoogleAuthCommand } from '@nzyme/google-auth/defineGoogleAuthCommand.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';

import type { CalendarCommandsOptions } from './CalendarCommandsOptions.js';
import { calendarService } from './calendarService.js';
import { defineCalendarBusyCommand } from './defineCalendarBusyCommand.js';
import { defineCalendarEventsCommand } from './defineCalendarEventsCommand.js';

/**
 * Defines the Calendar commands: sign-in and accounts, `events` (the account's own events) and `busy`
 * (when calendars are busy or their owners away). None creates, changes or deletes an event, a
 * calendar or its sharing.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarCommands(options: CalendarCommandsOptions): CommandClass[] {
    const { prefix = 'calendar', auth } = options;
    const params: GoogleCommandParams = { prefix, service: calendarService, auth: defineGoogleAuth(auth) };

    return [
        defineGoogleAuthCommand(params),
        defineGoogleAccountsCommand(params),
        defineCalendarEventsCommand(params),
        defineCalendarBusyCommand(params),
    ];
}
