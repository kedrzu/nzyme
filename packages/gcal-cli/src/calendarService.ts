import { calendar } from '@googleapis/calendar';

import type { GoogleService } from '@nzyme/google-auth/GoogleService.js';
import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';

/**
 * Google Calendar as a Google service: the narrowest scopes the commands need, and the account's
 * address as the id of its primary calendar.
 */
export const calendarService: GoogleService = immutable<GoogleService>({
    name: 'CALENDAR',
    scopes: [
        // Reading, creating, changing and deleting events; unlike the full `calendar` scope it cannot
        // change sharing or calendars.
        'https://www.googleapis.com/auth/calendar.events',
        // `freebusy.query` does not accept `calendar.events`.
        'https://www.googleapis.com/auth/calendar.events.freebusy',
        // `calendars.get`: the primary calendar's id, which is the account's address.
        'https://www.googleapis.com/auth/calendar.calendars.readonly',
    ],
    async resolveEmail(auth, rootUrl) {
        const primary = await calendar({ version: 'v3', auth }).calendars.get(
            { calendarId: 'primary', fields: 'id' },
            { rootUrl },
        );
        const email = primary.data.id;
        assert(email, 'Google Calendar reported no id for the primary calendar');
        return email;
    },
});
