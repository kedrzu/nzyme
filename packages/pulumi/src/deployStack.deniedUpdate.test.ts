import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, expect, test } from 'bun:test';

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
    await Promise.all(tempDirs.splice(0).map(dir => fs.rm(dir, { recursive: true })));
});

test("fails with AWS's message, and deploys nothing, after a denied update", async () => {
    const { deploy, countUps } = await setupStack(DENIED_STATE);

    await expect(deploy({ refresh: false })).rejects.toThrow(DENIAL);
    expect(await countUps()).toBe(0);
});

test('deploys with a refresh after a denied update', async () => {
    const { deploy, countUps } = await setupStack(DENIED_STATE);

    await deploy({ refresh: true });
    expect(await countUps()).toBe(1);
});

test.each([
    [
        'another failed update',
        { deployment: { resources: [{ urn: 'urn:asg', initErrors: ['timeout while waiting'] }] } },
    ],
    ['a stack never deployed', { deployment: null }],
])('deploys without a refresh after %s', async (_name, state) => {
    const { deploy, countUps } = await setupStack(state);

    await deploy({ refresh: false });
    expect(await countUps()).toBe(1);
});

/** A stack deployed by a script in place of the Pulumi CLI: it prints `state` as the exported one and logs its calls. */
async function setupStack(state: object) {
    const pulumiHome = await fs.mkdtemp(path.join(os.tmpdir(), 'deploy-stack-'));
    tempDirs.push(pulumiHome);
    const callsFile = path.join(pulumiHome, 'calls.log');
    const stateFile = path.join(pulumiHome, 'state.json');
    await fs.writeFile(callsFile, '');
    await fs.writeFile(stateFile, JSON.stringify(state));
    await fs.mkdir(path.join(pulumiHome, 'bin'));
    await fs.writeFile(
        path.join(pulumiHome, 'bin', 'pulumi'),
        `#!/bin/sh
echo " $* " >> '${callsFile}'
case " $* " in
    *' version '*) echo v3.999.0 ;;
    *' stack export '*) cat '${stateFile}' ;;
    *' stack output '*) echo '{}' ;;
    *' stack history '*) echo '[]' ;;
esac
`,
        { mode: 0o755 },
    );

    const stack = createContainer().resolve(defineStack({ name: 'umami', resources: () => ({}) }));

    return { deploy, countUps };

    async function deploy({ refresh }: { refresh: boolean }) {
        await deployStack(stack, {
            config: { project: 'test', pulumiHome },
            refresh,
            outputsLock: createSemaphore(1),
        });
    }

    async function countUps() {
        const calls = await fs.readFile(callsFile, 'utf8');
        return calls.split('\n').filter(call => call.includes(' up ')).length;
    }
}
