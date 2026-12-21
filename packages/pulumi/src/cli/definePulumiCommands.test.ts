import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';

import { definePulumiCommands } from './definePulumiCommands.js';

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) {
        await cleanup();
    }
});

test('`destroy --force` destroys the stack', async () => {
    const world = await setup();

    const result = await world.run(['destroy', '--force', 'orphan']);

    expect(result.exitCode).toBe(0);
    const destroys = await world.pulumiCalls('destroy');
    expect(destroys).toHaveLength(1);
    expect(destroys[0]).toContain('--yes');
    expect(destroys[0]).not.toContain('--preview-only');
    expect(world.beforeDestroyStack).toHaveBeenCalledTimes(1);
});

test('`destroy --preview --force` only asks Pulumi for a preview, whatever the other flags', async () => {
    const world = await setup();

    const result = await world.run(['destroy', '--preview', '--force', '--cancel', '--remove', 'orphan', 'other']);

    expect(result.exitCode).toBe(0);
    const destroys = await world.pulumiCalls('destroy');
    expect(destroys).toHaveLength(2);
    for (const destroy of destroys) {
        expect(destroy).toContain('--preview-only');
        expect(destroy).not.toContain('--yes');
    }

    expect(await world.pulumiCalls('cancel')).toEqual([]);
    expect(await world.pulumiCalls('stack rm')).toEqual([]);
    expect(await world.pulumiCalls('stack init')).toEqual([]);
    expect(world.beforeDestroyStack).not.toHaveBeenCalled();
    expect(world.afterDestroyStack).not.toHaveBeenCalled();
    expect(world.printed()).toContain('- aws:s3:Bucket files delete');
});

test('`destroy --preview --force` does not create a stack the backend does not have', async () => {
    const world = await setup();

    const result = await world.run(['destroy', '--preview', '--force', 'missing']);

    expect(result.exitCode).toBe(0);
    expect(await world.pulumiCalls('stack init')).toEqual([]);
    expect(await world.pulumiCalls('destroy')).toEqual([]);
});

/**
 * The commands over the real Pulumi SDK, with a fake `pulumi` binary in the Pulumi home that records how it was
 * called: whether a run destroys anything is decided by the arguments the binary receives.
 */
async function setup() {
    const root = await mkdtemp(join(tmpdir(), 'pulumi-commands-'));
    cleanups.push(() => rm(root, { recursive: true, force: true }));

    const callsFile = join(root, 'calls.log');
    await writeFile(callsFile, '');
    await mkdir(join(root, 'bin'));
    await writeFile(
        join(root, 'bin', 'pulumi'),
        `#!/bin/sh
# The SDK puts its global flag before the command, which the matching below starts from.
[ "$1" = --non-interactive ] && shift
echo "$*" >> '${callsFile}'
case "$*" in
    version*) echo v3.999.0 ;;
    'stack select --stack missing'*) echo "error: no stack named 'missing' found" >&2; exit 255 ;;
    'stack output'*) echo '{}' ;;
    'stack history'*) echo '[]' ;;
    destroy*) echo '- aws:s3:Bucket files delete' ;;
esac
`,
        { mode: 0o755 },
    );

    let printed = '';
    const log = spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
        printed += args.join(' ') + '\n';
    });
    cleanups.push(() => log.mockRestore());

    const beforeDestroyStack = mock(() => Promise.resolve());
    const afterDestroyStack = mock(() => Promise.resolve());
    const commands = definePulumiCommands({
        stacks: [],
        config: { project: 'test', cwd: root, pulumiHome: root },
        beforeDestroyStack,
        afterDestroyStack,
    });

    return {
        beforeDestroyStack,
        afterDestroyStack,
        printed: () => printed,
        run: (args: string[]) => runCommands({ commands, args }),
        async pulumiCalls(command: string) {
            const calls = await readFile(callsFile, 'utf8');
            return calls.split('\n').filter(call => call.startsWith(command));
        },
    };
}
