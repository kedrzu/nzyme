import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { LinearSignInRequiredError } from '@nzyme/linear/auth/LinearSignInRequiredError.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

import { fakeLinear } from '../backend/fakeLinear.js';
import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { tryAcquireLock } from '../state/lock.js';
import { StateStore } from '../state/StateStore.js';
import { runHook } from './hook.js';
import type { HookEvent } from './hook.js';

const TEXT = 'First paragraph.\n\nSecond paragraph.';
const MINUTE = 60 * 1000;

test('post-tool-use sends the edited file right away and only that one; stop sends the rest', async () => {
    const world = await setup();
    const plan = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    const memo = world.linear.addDocument({
        title: 'Memo',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.hook('session-start');

    await world.edit('workspace/plan.md', 'First', 'Edited first');
    await world.edit('workspace/memo.md', 'Second', 'Edited second');
    expect(
        await world.hook('post-tool-use', {
            tool_name: 'Edit',
            tool_input: { file_path: world.path('workspace/plan.md') },
        }),
    ).toBe('');

    expect(world.linear.document(plan.id)?.content).toBe(TEXT.replace('First', 'Edited first'));
    expect(world.linear.document(memo.id)?.content).toBe(TEXT);
    expect(world.linear.requests.filter(method => method.startsWith('list'))).toHaveLength(4);

    expect(await world.hook('stop')).toBe('');
    expect(world.linear.document(memo.id)?.content).toBe(TEXT.replace('Second', 'Edited second'));
});

test('post-tool-use does not wait for the lock: the file is left for the stop', async () => {
    const world = await setup();
    const plan = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.hook('session-start');
    await world.edit('workspace/plan.md', 'First', 'Edited first');

    const held = await tryAcquireLock(world.store.lockPath);
    const started = performance.now();
    expect(await world.hook('post-tool-use', { tool_input: { file_path: world.path('workspace/plan.md') } })).toBe('');
    expect(performance.now() - started).toBeLessThan(1000);
    expect(world.linear.document(plan.id)?.content).toBe(TEXT);
    await held?.release();

    await world.hook('stop');
    expect(world.linear.document(plan.id)?.content).toBe(TEXT.replace('First', 'Edited first'));
});

test('a post-tool-use push that is refused or conflicts tells the agent in the same turn', async () => {
    const world = await setup();
    const plan = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.hook('session-start');

    await world.write('teams/NEW/note.md', '# Note\n\nN.');
    const refused = await world.hook('post-tool-use', { tool_input: { file_path: world.path('teams/NEW/note.md') } });
    expect(contextOf(refused, 'PostToolUse')).toContain(
        '- documents/teams/NEW/note.md: A new file is created in the place its folder names',
    );

    world.linear.editDocument(plan.id, { content: TEXT.replace('First', 'Bob’s first'), by: world.bob });
    await world.edit('workspace/plan.md', 'First', 'Ana’s first');
    const conflict = await world.hook('post-tool-use', { tool_input: { file_path: world.path('workspace/plan.md') } });
    expect(contextOf(conflict, 'PostToolUse')).toContain('Linear sync: conflict in `documents/workspace/plan.md`');
    expect(world.linear.document(plan.id)?.content).toBe(TEXT.replace('First', 'Bob’s first'));
});

test('stop blocks once for a conflict its push created, never right after a block', async () => {
    const world = await setup();
    const plan = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.hook('session-start');
    world.linear.editDocument(plan.id, { content: TEXT.replace('First', 'Bob’s first'), by: world.bob });
    await world.edit('workspace/plan.md', 'First', 'Ana’s first');

    expect(await world.hook('stop', { stop_hook_active: true })).toBe('');
    // The conflict exists now, so a later stop does not block for it again.
    expect(await world.hook('stop', { stop_hook_active: false })).toBe('');

    const other = world.linear.addDocument({
        title: 'Other',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    world.clock += 20 * MINUTE;
    await world.hook('prompt');
    world.linear.editDocument(other.id, { content: TEXT.replace('Second', 'Bob’s second'), by: world.bob });
    await world.edit('workspace/other.md', 'Second', 'Ana’s second');
    const blocked: unknown = JSON.parse(await world.hook('stop', { stop_hook_active: false }));
    expect(blocked).toMatchObject({ decision: 'block' });
    expect(fieldOf(blocked, 'reason')).toContain('conflict in `documents/workspace/other.md`');
});

test('a prompt pulls at most once a minute, bringing in a text another person’s push sent', async () => {
    const world = await setup();
    const plan = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.hook('session-start');
    const bobs = world.linear.backendAs(world.bob);
    const sent = await bobs.updateDocument({
        id: plan.id,
        title: 'Plan',
        content: TEXT.replace('First', 'Bob’s first'),
    });
    await bobs.touchDocument({ id: plan.id, color: sent.color });
    const listings = () => world.linear.requests.filter(method => method === 'listDocuments').length;
    const before = listings();

    world.clock += 30 * 1000;
    expect(await world.hook('prompt')).toBe('');
    expect(listings()).toBe(before);

    world.clock += 40 * 1000;
    expect(contextOf(await world.hook('prompt'), 'UserPromptSubmit')).toContain('documents/workspace/plan.md');
    expect(listings()).toBe(before + 1);
    expect(await readFile(world.path('workspace/plan.md'), 'utf8')).toContain('Bob’s first');
});

test('the first pull says the mirror was made, never listing every file as changed', async () => {
    const world = await setup();
    world.linear.addDocument({ title: 'Plan', content: TEXT, container: { kind: 'workspace' }, by: world.bob });
    // A file created before the first pull: its document is tracked, yet the mirror is still new.
    await world.write('private/idea.md', '# Idea\n\nKeep it.\n');
    await world.hook('post-tool-use', { tool_input: { file_path: world.path('private/idea.md') } });

    const context = contextOf(await world.hook('session-start'), 'SessionStart');

    expect(context).toContain('made the mirror of Linear in documents/: 1 file.');
    expect(context).not.toContain('changed from Linear');
});

test('a sign-in that is needed is told once per session, and the session goes on', async () => {
    const world = await setup({
        backend: () => ({
            ...world.linear.backendAs(world.ana),
            viewer: () =>
                Promise.reject(new LinearSignInRequiredError('No Linear sign-in is stored', 'bun linear auth')),
        }),
    });

    const first = await world.hook('session-start', { session_id: 's1' });
    expect(contextOf(first, 'SessionStart')).toContain('run `bun linear auth`, then retry');
    world.clock += 6 * MINUTE;
    expect(await world.hook('prompt', { session_id: 's1' })).toBe('');
    world.clock += 6 * MINUTE;
    expect(contextOf(await world.hook('prompt', { session_id: 's2' }), 'UserPromptSubmit')).toContain(
        'bun linear auth',
    );
});

interface SetupOptions {
    backend?: () => LinearDocsBackend;
}

async function setup(options: SetupOptions = {}) {
    const repo = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-hook-')));
    await git(repo, 'init', '-q');
    const documents = join(repo, 'documents');
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const bob = linear.addUser('Bob');
    const world = {
        linear,
        ana,
        bob,
        clock: Date.parse('2026-12-14T10:00:00Z'),
        store: new StateStore(join(repo, '.git', 'linear-docs')),
        path: (path: string) => join(documents, path),
        hook(event: HookEvent, input: Record<string, unknown> = {}) {
            return runHook({
                event,
                input: JSON.stringify({ cwd: repo, ...input }),
                cwd: repo,
                commandHint: 'bun docs',
                createBackend: () => options.backend?.() ?? linear.backendAs(ana),
                now: () => world.clock,
            });
        },
        async write(path: string, content: string) {
            await mkdir(dirname(join(documents, path)), { recursive: true });
            await writeFile(join(documents, path), content);
        },
        async edit(path: string, from: string, to: string) {
            const content = await readFile(join(documents, path), 'utf8');
            await writeFile(join(documents, path), content.replace(from, to));
        },
    };
    return world;
}

function contextOf(output: string, hookEventName: string): string {
    const parsed: unknown = JSON.parse(output);
    expect(parsed).toMatchObject({ hookSpecificOutput: { hookEventName } });
    const specific = isPlainObject(parsed) ? parsed.hookSpecificOutput : null;
    return fieldOf(specific, 'additionalContext');
}

function fieldOf(value: unknown, name: string): string {
    const field = isPlainObject(value) ? value[name] : null;
    return typeof field === 'string' ? field : '';
}

async function git(cwd: string, ...args: string[]) {
    const child = Bun.spawn(['git', '-C', cwd, ...args], { stdout: 'ignore', stderr: 'ignore' });
    await child.exited;
}
