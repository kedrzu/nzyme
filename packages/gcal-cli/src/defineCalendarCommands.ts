import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { defineGoogleAccountsCommand } from '@nzyme/google-auth/defineGoogleAccountsCommand.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';
import { defineGoogleAuthCommand } from '@nzyme/google-auth/defineGoogleAuthCommand.js';
import type { GoogleCommandParams } from '@nzyme/google-auth/GoogleCommandParams.js';

import type { CalendarCommandsOptions } from './CalendarCommandsOptions.js';
import { calendarService } from './calendarService.js';
import { defineCalendarBusyCommand } from './defineCalendarBusyCommand.js';
import { defineCalendarCreateCommand } from './defineCalendarCreateCommand.js';
import { defineCalendarDeleteCommand } from './defineCalendarDeleteCommand.js';
import { defineCalendarEventsCommand } from './defineCalendarEventsCommand.js';
import { defineCalendarSlotsCommand } from './defineCalendarSlotsCommand.js';
import { defineCalendarTimezoneCommand } from './defineCalendarTimezoneCommand.js';
import { defineCalendarUpdateCommand } from './defineCalendarUpdateCommand.js';

/**
 * Defines the Calendar commands: sign-in and accounts, `events` (the account's own events), `busy`
 * (when calendars are busy or their owners away), `create` (an event on a calendar the account writes to,
 * inviting its attendees), and `update` and `delete` (an event that calendar organizes), each write
 * recorded in `journal` when given. With `people`, also `slots`
 * (free times shared by several people) and `timezone` (publishing the machine's time zone to the people
 * list). None touches another organizer's event, a calendar or its sharing.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarCommands(options: CalendarCommandsOptions): CommandClass[] {
    const { prefix = 'calendar', auth, people, journal } = options;
    const params: GoogleCommandParams = { prefix, service: calendarService, auth: defineGoogleAuth(auth) };
    const commands = [
        defineGoogleAuthCommand(params),
        defineGoogleAccountsCommand(params),
        defineCalendarEventsCommand(params),
        defineCalendarBusyCommand(params),
        defineCalendarCreateCommand({ ...params, journal }),
        defineCalendarUpdateCommand({ ...params, journal }),
        defineCalendarDeleteCommand({ ...params, journal }),
    ];

    if (people) {
        commands.push(
            defineCalendarSlotsCommand({ ...params, people }),
            defineCalendarTimezoneCommand({ ...params, people }),
        );
    }

    return commands;
}
