import type { automation } from '@pulumi/pulumi';
import { execa } from 'execa';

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

/** The part of `pulumi stack export` read here. */
interface StackState {
    /** Null for a stack that was created and never deployed. */
    deployment: { resources?: StackStateResource[] } | null;
}

interface StackStateResource {
    urn: string;
    /** Errors of the resource's last create or update, kept until one succeeds or a refresh reads the resource. */
    initErrors?: string[];
}

/**
 * Throws when AWS refused an update in the stack's last deploy. Call it before an `up` that does not refresh.
 *
 * A refused update can leave the new values in Pulumi's state. The next `up` compares the code with that
 * state, sends nothing to AWS, clears the error and reports success, so the change is lost without a trace.
 * Only a refresh sees what AWS really holds.
 *
 * Other failed updates can end the same way, but they do not stop the deploy: a timeout, for one, comes
 * after AWS took the change, and deploying again is how it is cleared.
 */
export async function assertNoDeniedUpdates(stack: automation.Stack) {
    const { workspace } = stack;

    // Not `stack.exportStack()`: it decrypts every secret in the state (`--show-secrets`).
    const { stdout } = await execa(
        workspace.pulumiCommand.command,
        ['stack', 'export', '--stack', stack.name, '--non-interactive'],
        {
            cwd: workspace.workDir,
            env: { PULUMI_HOME: workspace.pulumiHome, ...workspace.envVars },
        },
    );

    const { deployment } = JSON.parse(stdout) as StackState;
    const denials: string[] = [];

    for (const { urn, initErrors } of deployment?.resources ?? []) {
        const errors = initErrors?.filter(error => ACCESS_DENIED_MARKERS.some(marker => error.includes(marker)));
        if (errors?.length) {
            denials.push(`${urn}\n${errors.join('\n')}`);
        }
    }

    if (denials.length === 0) {
        return;
    }

    throw new Error(
        [
            `AWS refused an update in the last deploy of stack ${stack.name}, and Pulumi's state may record it as done.`,
            'Deploy the stack with --refresh, as a principal allowed to make the change.',
            ...denials,
        ].join('\n'),
    );
}
