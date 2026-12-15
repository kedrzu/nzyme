/**
 * The real id of the calendar a `--calendar` value names: `primary`, or the account's own address in any
 * case, is the account's address in lower case; any other id as given.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function resolveCalendarId(calendarId: string, account: string): string {
    const email = account.toLowerCase();
    return calendarId === 'primary' || calendarId.toLowerCase() === email ? email : calendarId;
}
