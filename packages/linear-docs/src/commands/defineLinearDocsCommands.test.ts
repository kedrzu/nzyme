import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import { defineService } from '@nzyme/ioc/Service.js';
import type { LinearAuthShape } from '@nzyme/linear/auth/defineLinearAuth.js';

import { fakeLinear } from '../backend/fakeLinear.js';
import { defineLinearDocsCommands } from './defineLinearDocsCommands.js';

const spies: { mockRestore(): void }[] = [];

afterEach(() => {
    for (const spy of spies.splice(0)) {
        spy.mockRestore();
    }
});

test('`docs comment` takes its text from stdin, and `docs update` checks its options before Linear is asked', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website', { lead: world.ana });
    expect((await world.run(['docs', 'pull'])).exitCode).toBe(0);

    const commented = await world.run(['docs', 'comment', 'website'], 'Found the contract.\n');
    expect(commented.stdout).toStartWith('Commented on Website: https://linear.app/fake/comment/');

    const before = world.linear.requests.length;
    const wrong = await world.run(['docs', 'update', 'website', '--health', 'fine', 'All good.']);
    expect(wrong.exitCode).not.toBe(0);
    expect(wrong.stdout + wrong.errors).toContain('--health is one of onTrack, atRisk, offTrack');
    expect(world.linear.requests.slice(before)).toEqual([]);

    const updated = await world.run([
        'docs',
        'update',
        'website',
        '--health',
        'onTrack',
        '--status',
        'completed',
        'Shipped.',
    ]);
    expect(updated.stdout).toContain('Posted an update on Website, and moved it to completed:');
    expect(world.linear.project(website.id)?.statusId).toBe('status-completed');

    await world.run(['docs', 'pull']);
    expect(await world.read('projects/website/comments.md')).toContain('Found the contract.');
    expect(await world.read('projects/website/updates.md')).toContain('Shipped.');
});

async function setup() {
    const repo = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-commands-')));
    await Bun.spawn(['git', '-C', repo, 'init', '-q'], { stdout: 'ignore', stderr: 'ignore' }).exited;
    spies.push(spyOn(process, 'cwd').mockReturnValue(repo));
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const commands = defineLinearDocsCommands({
        auth: defineService({
            name: 'UnusedLinearAuth',
            setup(): LinearAuthShape {
                throw new Error('The fake backend needs no sign-in');
            },
        }),
        createBackend: () => linear.backendAs(ana),
    });
    return {
        linear,
        ana,
        run: (args: string[], stdin?: string) => runCommands({ commands, args, stdin }),
        read: (path: string) => readFile(join(repo, 'documents', path), 'utf8'),
    };
}
