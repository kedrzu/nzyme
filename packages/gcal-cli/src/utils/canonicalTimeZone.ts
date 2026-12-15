/**
 * The canonical spelling of an IANA time zone (`europe/warsaw` → `Europe/Warsaw`); `undefined` when it
 * is not one.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function canonicalTimeZone(timeZone: string): string | undefined {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    } catch {
        return undefined;
    }
}
