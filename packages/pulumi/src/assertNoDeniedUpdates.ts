import type { automation } from '@pulumi/pulumi';
import { execa } from 'execa';

import type { StackState } from './findDeniedUpdates.js';
import { findDeniedUpdates } from './findDeniedUpdates.js';

/**
 * Throws when AWS refused an update in the stack's last deploy. Call it before an `up` that does not refresh.
 *
 * A refused update can leave the new values in Pulumi's state. The next `up` compares the code with that
 * state, sends nothing to AWS, clears the error and reports success, so the change is lost without a trace.
 * Only a refresh sees what AWS really holds.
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

    const denied = findDeniedUpdates(JSON.parse(stdout) as StackState);
    if (denied.length === 0) {
        return;
    }

    throw new Error(
        [
            `AWS refused an update in the last deploy of stack ${stack.name}, and Pulumi's state may record it as done.`,
            'Deploy the stack with --refresh, as a principal allowed to make the change.',
            ...denied.map(({ urn, errors }) => `${urn}\n${errors.join('\n')}`),
        ].join('\n'),
    );
}
