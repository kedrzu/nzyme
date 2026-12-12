/**
 * The client address behind one load balancer: the last entry of `x-forwarded-for`, or `null` when there is none.
 * @util
 *
 * The load balancer appends the address that connected to it, so only the last entry is its own; every
 * entry before it is whatever the client sent and can be spoofed. With a second proxy in front of the load
 * balancer (a CDN), the last entry is that proxy's address: switch to an explicit trusted-hop count here,
 * and every server reading the client address through this helper follows.
 *
 * Takes the header as Fetch's `Headers.get` or Node's `IncomingHttpHeaders` hold it; of a repeated
 * header, the last value is the load balancer's.
 *
 * @__NO_SIDE_EFFECTS__
 */
export function getTrustedClientIp(forwardedFor: string | readonly string[] | null | undefined): string | null {
    const header = typeof forwardedFor === 'string' ? forwardedFor : forwardedFor?.at(-1);
    return header?.split(',').at(-1)?.trim() || null;
}
