/**
 * The IANA time zone this machine's clock is set to.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function machineTimeZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
