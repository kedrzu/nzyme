import { immutable } from '@nzyme/utils/immutable.js';

/**
 * Phrases AWS puts in an error when it refuses a call for lack of permissions.
 * `AccessDenied`/`AccessDeniedException` cover most services, `UnauthorizedOperation` is EC2's
 * spelling and `AuthorizationError` is SNS's.
 */
export const ACCESS_DENIED_MARKERS = immutable([
    'AccessDeniedException',
    'AccessDenied',
    'UnauthorizedOperation',
    'AuthorizationError',
    'is not authorized to perform',
    'is not authorized to access',
]);

/**
 * The part of `pulumi stack export` that {@link findDeniedUpdates} reads.
 */
export interface StackState {
    /** Null for a stack that was created and never deployed. */
    deployment: {
        resources?: StackStateResource[];
    } | null;
}

/**
 * A resource in {@link StackState}.
 */
export interface StackStateResource {
    urn: string;
    /** Errors of the resource's last create or update, kept until one succeeds or a refresh reads the resource. */
    initErrors?: string[];
}

/**
 * A resource whose last update AWS refused.
 */
export interface DeniedUpdate {
    urn: string;
    /** What the provider reported, with AWS's message in it. */
    errors: string[];
}

/**
 * Finds the resources whose last update AWS refused, from the errors Pulumi keeps in the stack's state.
 *
 * Other failures are left out on purpose: a timeout, for one, is cleared by simply deploying again.
 * @__NO_SIDE_EFFECTS__
 */
export function findDeniedUpdates(state: StackState): DeniedUpdate[] {
    const denied: DeniedUpdate[] = [];

    for (const { urn, initErrors } of state.deployment?.resources ?? []) {
        const errors = initErrors?.filter(error => ACCESS_DENIED_MARKERS.some(marker => error.includes(marker)));
        if (errors?.length) {
            denied.push({ urn, errors });
        }
    }

    return denied;
}
