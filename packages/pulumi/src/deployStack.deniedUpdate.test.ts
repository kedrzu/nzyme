import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { automation } from '@pulumi/pulumi';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { createContainer } from '@nzyme/ioc/Container.js';
import { createSemaphore } from '@nzyme/utils/createSemaphore.js';

import { defineStack } from './defineStack.js';
import { deployStack } from './deployStack.js';

const DENIAL =
    'updating LB Listener Rule: api error AccessDenied: User: arn:aws:sts::123456789012:assumed-role/ci/build ' +
    'is not authorized to perform: elasticloadbalancing:ModifyRule';
const DENIED_STATE = { deployment: { resources: [{ urn: 'urn:healthy' }, { urn: 'urn:rule', initErrors: [DENIAL] }] } };

const tempDirs: string[] = [];

afterEach(async () => {
    mock.restore();
    await Promise.all(tempDirs.splice(0).map(dir => fs.rm(dir, { recursive: true })));
});

test("fails with AWS's message, and deploys nothing, after a denied update", async () => {
    const { up, deploy } = await setupStack(DENIED_STATE);

    await expect(deploy({ refresh: false })).rejects.toThrow(DENIAL);
    expect(up).not.toHaveBeenCalled();
});

test('deploys with a refresh after a denied update', async () => {
    const { up, deploy } = await setupStack(DENIED_STATE);

    await deploy({ refresh: true });
    expect(up).toHaveBeenCalledTimes(1);
});

test.each([
    [
        'another failed update',
        { deployment: { resources: [{ urn: 'urn:asg', initErrors: ['timeout while waiting'] }] } },
    ],
    ['a stack never deployed', { deployment: null }],
])('deploys without a refresh after %s', async (_name, state) => {
    const { up, deploy } = await setupStack(state);

    await deploy({ refresh: false });
    expect(up).toHaveBeenCalledTimes(1);
});

/** A stack whose Pulumi CLI is a script printing `state`, so the test needs neither the CLI nor a backend. */
async function setupStack(state: object) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deploy-stack-'));
    tempDirs.push(dir);
    const command = path.join(dir, 'pulumi');
    await fs.writeFile(command, `#!/bin/sh\ncat <<'STATE'\n${JSON.stringify(state)}\nSTATE\n`, { mode: 0o755 });

    const up = mock(() => Promise.resolve({ outputs: {} }));
    const pulumiCommand = Object.create(automation.PulumiCommand.prototype, {
        command: { value: command },
    }) as automation.PulumiCommand;
    spyOn(automation.PulumiCommand, 'install').mockResolvedValue(pulumiCommand);
    spyOn(automation.LocalWorkspace, 'createOrSelectStack').mockResolvedValue({
        name: 'umami',
        workspace: { pulumiCommand, workDir: dir, envVars: {} },
        up,
    } as unknown as automation.Stack);

    const stack = createContainer().resolve(defineStack({ name: 'umami', resources: () => ({}) }));
    const deploy = ({ refresh }: { refresh: boolean }) =>
        deployStack(stack, { config: { project: 'test' }, refresh, outputsLock: createSemaphore(1) });

    return { up, deploy };
}
