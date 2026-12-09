import { WebAPIPlatformError } from '@slack/web-api';

import { immutable } from '@nzyme/utils/immutable.js';
import { withTimeout } from '@nzyme/utils/withTimeout.js';

import { SlackSignInRequiredError } from './SlackSignInRequiredError.js';

/**
 * Bounds a single attempt of {@link pollSlackUntil}. `createSlackClient` already sets a 10s per-call
 * timeout with 2 retries, but a wait loop that runs unattended for up to 8 hours must not be able to
 * hang on one request even if that configuration ever changes underneath it — this is a second,
 * independent bound. Generous enough to outlast the SDK's own retries (up to ~3 attempts at 10s).
 */
const ATTEMPT_TIMEOUT_MS = 45_000;

/**
 * Slack error codes that mean the token itself is no longer usable — nothing later in the wait can
 * succeed either, so continuing only burns the caller's deadline for no chance of an answer.
 * `token_expired` belongs here because every poll already asks the auth (`defineSlackAuth`) for a fresh
 * token: an expired one reaching Slack means the refresh itself could not renew it. Every
 * other failure (a dropped connection, a laptop asleep, a momentarily slow Slack, rate limiting) is
 * transient: the wait must survive it and simply poll again, never report it as "nobody answered".
 */
const FATAL_AUTH_ERROR_CODES = immutable(
    new Set(['invalid_auth', 'token_revoked', 'account_inactive', 'token_expired']),
);

/** Arguments of {@link pollSlackUntil}. */
export interface PollSlackUntilParams<T> {
    /** One bounded attempt; `undefined` means "nothing yet, try again". */
    attempt: () => Promise<T | undefined>;
    pollIntervalMs: number;
    /** Wall-clock instant (`Date.now()` milliseconds) to give up at. */
    deadline: number;
}

/**
 * Repeats `attempt` every `pollIntervalMs` until it returns a value or `deadline` passes — the loop
 * behind every step of a wait that has to survive hours unattended. The deadline is a wall-clock
 * instant re-read from `Date.now()` on every iteration, never accumulated from sleeps: a laptop that
 * suspends for the night wakes up, finds the deadline already past, and reports timed out immediately
 * rather than having silently "waited" through the suspend and then some.
 *
 * A transport failure (dropped connection, DNS hiccup, a slow Slack) is swallowed and retried on the
 * next iteration — it must never be mistaken for "no reply arrived". Only a fatal auth failure
 * (revoked/invalid/expired token, or a sign-in the auth (`defineSlackAuth`) says is needed) aborts,
 * by rethrowing so the command's own `resolveSlackFailure` handling reports it. Each attempt is bounded
 * by its own timeout on top of the client's per-call one, so no single attempt can hang the loop.
 * @util
 */
export async function pollSlackUntil<T>(params: PollSlackUntilParams<T>): Promise<T | undefined> {
    const { attempt, pollIntervalMs, deadline } = params;

    for (;;) {
        const value = await tryAttempt(attempt);
        if (value !== undefined) {
            return value;
        }

        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
            return undefined;
        }

        await Bun.sleep(Math.min(pollIntervalMs, remainingMs));
    }
}

/** One attempt bounded by {@link ATTEMPT_TIMEOUT_MS}; a transient failure comes back as `undefined`,
 *  deliberately indistinguishable from "nothing yet" since both mean "keep waiting". */
async function tryAttempt<T>(attempt: () => Promise<T | undefined>): Promise<T | undefined> {
    try {
        // A Slack SDK call takes no AbortSignal, so an attempt can only be abandoned on timeout, not
        // truly cancelled — still enough to stop the loop from hanging on it.
        return await withTimeout({ timeoutMs: ATTEMPT_TIMEOUT_MS, operation: attempt() });
    } catch (error) {
        if (isFatalAuthError(error) || error instanceof SlackSignInRequiredError) {
            throw error;
        }
        return undefined;
    }
}

function isFatalAuthError(error: unknown): boolean {
    return error instanceof WebAPIPlatformError && FATAL_AUTH_ERROR_CODES.has(error.data.error);
}
