import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { LinearNetworkError } from '../backend/errors.js';
import { fakeLinear } from '../backend/fakeLinear.js';
import type { LinearContainer, LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { StateStore } from '../state/StateStore.js';
import { pathExists } from '../utils/pathExists.js';
import { pull } from './pull.js';
import type { PullMode, PullReport } from './pull.js';
import { push } from './push.js';

test('a pull puts every document where its container and parent say, and lists each file in INDEX.md', async () => {
    const world = await setup();
    const { linear, ana, bob } = world;
    const website = linear.addProject('Website relaunch', { content: 'Why we relaunch.' });
    const notes = linear.addDocument({ title: 'My notes', content: 'Mine.', container: world.mine, by: ana });
    linear.addDocument({ title: 'Plan', content: 'Steps.', parentId: notes.id, by: ana });
    const bobs = linear.addDocument({ title: 'Bob draft', content: 'Draft.', container: personal(bob), by: bob });
    linear.shareDocument(bobs.id, ana);
    linear.addDocument({ title: 'Hidden', content: 'Not shared.', container: personal(bob), by: bob });
    linear.addDocument({ title: 'Handbook', content: 'Rules.', container: { kind: 'workspace' }, by: bob });
    linear.addDocument({ title: 'Brief', content: 'Brief.', container: project(website), by: bob });
    linear.addDocument({
        title: 'Runbook',
        content: 'Run.',
        container: { kind: 'team', id: 't1', key: 'OPS' },
        by: bob,
    });
    linear.addDocument({
        title: 'Spec',
        content: 'Spec.',
        container: { kind: 'issue', id: 'i1', identifier: 'DEV-12' },
        by: bob,
    });
    linear.addDocument({
        title: 'Retro',
        content: 'Retro.',
        container: { kind: 'cycle', id: 'c1', teamKey: 'DEV', number: 7 },
        by: bob,
    });
    linear.addDocument({
        title: 'Goals',
        content: 'Goals.',
        container: { kind: 'initiative', id: 'n1', name: 'Growth 2027' },
        by: bob,
    });
    linear.addDocument({
        title: 'Notes',
        content: 'Notes.',
        container: { kind: 'release', id: 'r1', name: 'v1.2' },
        by: bob,
    });
    linear.addDocument({ title: 'Odd', content: 'Odd.', container: { kind: 'other' }, by: bob });
    linear.addProjectUpdate(website.id, 'Going well.', bob);
    linear.addProjectComment(website.id, 'Found the contract.', bob);

    const report = await world.pull();

    expect(report.mirrorCreated).toBe(true);
    expect(report.written.toSorted()).toEqual(
        [
            'private/my-notes.md',
            'private/my-notes/plan.md',
            'shared-with-me/bob/bob-draft.md',
            'workspace/handbook.md',
            'projects/website-relaunch/brief.md',
            'projects/website-relaunch/overview.md',
            'projects/website-relaunch/updates.md',
            'projects/website-relaunch/comments.md',
            'teams/OPS/runbook.md',
            'issues/DEV-12/spec.md',
            'cycles/DEV-7/retro.md',
            'initiatives/growth-2027/goals.md',
            'releases/v1-2/notes.md',
            'other/odd.md',
        ].toSorted(),
    );
    expect(report.other).toEqual(['other/odd.md']);
    expect(await world.read('private/my-notes.md')).toBe(`---\nlinear: ${notes.id}\n---\n# My notes\n\nMine.`);
    expect(await world.read('projects/website-relaunch/overview.md')).toBe(
        `---\nlinear: ${website.id}\n---\n# Website relaunch\n\nWhy we relaunch.`,
    );
    expect(await world.read('projects/website-relaunch/updates.md')).toContain('Going well.');
    expect(await world.read('projects/website-relaunch/comments.md')).toContain('Found the contract.');

    const index = await world.read('INDEX.md');
    expect(index).toContain(
        `| \`private/my-notes/plan.md\` | Plan | document | Private, page of My notes | https://linear.app/fake/document/`,
    );
    expect(index).toContain(
        '| `shared-with-me/bob/bob-draft.md` | Bob draft | document | Private to Bob, shared with you |',
    );
    expect(index).toContain(
        `| \`projects/website-relaunch/overview.md\` | Website relaunch | project overview | Project Website relaunch | ${website.url} |`,
    );
    expect(index).toContain(
        '| `projects/website-relaunch/comments.md` | Website relaunch: comments | project log: comments (read-only) |',
    );
    // Every file the pull wrote has its row, and nothing else does.
    expect(index.split('\n').filter(line => line.startsWith('| `'))).toHaveLength(report.written.length);
});

test('a document renamed or moved in Linear moves locally, its pages with it, unless it holds unsent edits', async () => {
    const world = await setup();
    const { linear, ana, bob } = world;
    const notes = linear.addDocument({ title: 'Notes', content: 'N.', container: { kind: 'workspace' }, by: bob });
    linear.addDocument({ title: 'Child', content: 'C.', parentId: notes.id, by: bob });
    const memo = linear.addDocument({ title: 'Memo', content: 'M.', container: { kind: 'workspace' }, by: bob });
    await world.pull();
    await world.write('workspace/memo.md', `---\nlinear: ${memo.id}\n---\n# Memo\n\nM, edited here.`);

    linear.editDocument(notes.id, { title: 'Meeting notes', by: bob });
    linear.editDocument(memo.id, { title: 'Memo renamed', by: bob });
    const report = await world.pull();

    expect(report.moved).toEqual([
        { from: 'workspace/notes.md', to: 'workspace/meeting-notes.md' },
        { from: 'workspace/notes/child.md', to: 'workspace/meeting-notes/child.md' },
    ]);
    expect(await world.exists('workspace/notes')).toBe(false);
    expect(report.kept).toEqual([
        {
            path: 'workspace/memo.md',
            reason: 'Linear has it at `workspace/memo-renamed.md`; it moves there once its edits are sent.',
        },
    ]);
    expect(await world.read('workspace/memo.md')).toContain('M, edited here.');

    linear.editDocument(notes.id, { container: personal(ana), by: ana });
    const moved = await world.pull();
    expect(moved.moved.map(move => move.to)).toEqual(['private/meeting-notes.md', 'private/meeting-notes/child.md']);
});

test('a file deleted or moved locally comes back where Linear has it, and an edited read-only file is put back', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const website = linear.addProject('Website');
    linear.addDocument({ title: 'Handbook', content: 'Rules.', container: { kind: 'workspace' }, by: bob });
    linear.addDocument({ title: 'Brief', content: 'Brief.', container: project(website), by: bob });
    linear.addProjectComment(website.id, 'Found it.', bob);
    await world.pull();
    const handbook = await world.read('workspace/handbook.md');
    const comments = await world.read('projects/website/comments.md');
    const requests = linear.requests.length;

    await rm(join(world.documents, 'workspace/handbook.md'));
    await mkdir(join(world.documents, 'private'), { recursive: true });
    await rename(join(world.documents, 'projects/website/brief.md'), join(world.documents, 'private/brief.md'));
    await world.write('projects/website/comments.md', 'my own log');
    const report = await world.pull();

    expect(report.restored.toSorted()).toEqual(['projects/website/comments.md', 'workspace/handbook.md']);
    expect(report.moved).toEqual([{ from: 'private/brief.md', to: 'projects/website/brief.md' }]);
    expect(await world.read('workspace/handbook.md')).toBe(handbook);
    expect(await world.read('projects/website/comments.md')).toBe(comments);
    // Nothing was written to Linear: the folder never moves or deletes a document.
    expect(
        linear.requests.slice(requests).filter(method => method.startsWith('create') || method.startsWith('update')),
    ).toEqual([]);
});

test('a record gone from Linear removes its file only after a complete listing, never one with unsent edits', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const old = linear.addDocument({ title: 'Old', content: 'Old.', container: { kind: 'workspace' }, by: bob });
    const edited = linear.addDocument({ title: 'Edited', content: 'E.', container: { kind: 'workspace' }, by: bob });
    await world.pull();
    await world.write('workspace/edited.md', `---\nlinear: ${edited.id}\n---\n# Edited\n\nUnsent.`);
    linear.archiveDocument(old.id);
    linear.archiveDocument(edited.id);

    linear.failNext('listProjects', new Error('listing broke'));
    await expect(world.pull()).rejects.toThrow('listing broke');
    expect(await world.exists('workspace/old.md')).toBe(true);
    // An incremental listing holds only what changed, so it never tells a record is gone.
    expect((await world.pull('incremental')).removed).toEqual([]);
    expect(await world.exists('workspace/old.md')).toBe(true);

    const report = await world.pull();
    expect(report.removed).toEqual(['workspace/old.md']);
    expect(await world.exists('workspace/old.md')).toBe(false);
    expect(report.kept.map(note => note.path)).toEqual(['workspace/edited.md']);
    expect(await world.read('workspace/edited.md')).toContain('Unsent.');
    expect(await world.read('INDEX.md')).not.toContain('old.md');
});

test('a file kept at its own name beside an untracked one stays there, and INDEX.md lists where each file is', async () => {
    const world = await setup();
    const { linear, bob } = world;
    linear.addDocument({ title: 'Notes', content: 'N.', container: { kind: 'workspace' }, by: bob });
    const memo = linear.addDocument({ title: 'Memo', content: 'M.', container: { kind: 'workspace' }, by: bob });
    await world.write('workspace/notes.md', '# Mine\n\nNot synced yet.');
    await world.pull();
    expect(await world.read('workspace/notes-2.md')).toContain('N.');
    await world.write('workspace/memo.md', `---\nlinear: ${memo.id}\n---\n# Memo\n\nM, edited here.`);
    linear.editDocument(memo.id, { title: 'Memo renamed', by: bob });

    const report = await world.pull();

    expect(report.moved).toEqual([]);
    expect(await world.read('workspace/notes-2.md')).toContain('N.');
    const index = await world.read('INDEX.md');
    expect(index).toContain('| `workspace/notes-2.md` | Notes |');
    expect(index).toContain('| `workspace/memo.md` | Memo renamed |');
    expect(index).not.toContain('memo-renamed.md');
    expect((await world.pull()).moved).toEqual([]);
});

test('a file holding an id the state lost is merged with Linear on the push, never sent over it', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const doc = linear.addDocument({ title: 'Plan', content: 'Old.', container: { kind: 'workspace' }, by: bob });
    await world.pull();
    await world.write('workspace/plan.md', `---\nlinear: ${doc.id}\n---\n# Plan\n\nAna's text.`);
    linear.editDocument(doc.id, { content: "Bob's text.", by: bob });
    await world.forgetState();

    await world.pull();
    const report = await world.push();

    expect(report.conflicts).toEqual(['workspace/plan.md']);
    expect(linear.document(doc.id)?.content).toBe("Bob's text.");
    const file = await world.read('workspace/plan.md');
    expect(file).toContain("Ana's text.");
    expect(file).toContain("Bob's text.");
});

test('a text-only edit in Linear, which leaves updatedAt alone, reaches the file on the next pull', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const handbook = linear.addDocument({
        title: 'Handbook',
        content: 'Rules.',
        container: { kind: 'workspace' },
        by: bob,
    });
    await world.pull();

    linear.editDocument(handbook.id, { content: 'New rules.', by: bob });
    const report = await world.pull();

    expect(report.written).toEqual(['workspace/handbook.md']);
    expect(await world.read('workspace/handbook.md')).toBe(
        `---\nlinear: ${handbook.id}\n---\n# Handbook\n\nNew rules.`,
    );
});

test('a push followed by a pull leaves the file as it is, with Linear normalising the Markdown', async () => {
    const world = await setup({ normalizeContent: content => content.replaceAll('* ', '- ').trimEnd() });
    const { linear, bob } = world;
    const handbook = linear.addDocument({
        title: 'Handbook',
        content: 'Rules.',
        container: { kind: 'workspace' },
        by: bob,
    });
    await world.pull();

    await world.write('workspace/handbook.md', `---\nlinear: ${handbook.id}\n---\n# Handbook\n\n* one\n* two\n`);
    const pushed = await world.push();
    expect(pushed.updated).toEqual(['workspace/handbook.md']);
    const settled = await world.read('workspace/handbook.md');
    expect(settled).toBe(`---\nlinear: ${handbook.id}\n---\n# Handbook\n\n- one\n- two`);

    const report = await world.pull();
    expect(report.written).toEqual([]);
    expect(report.moved).toEqual([]);
    expect(await world.read('workspace/handbook.md')).toBe(settled);
});

test('an incremental pull fetches only the records whose updatedAt moved, and the project files of new entries', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const website = linear.addProject('Website', { content: 'Why.' });
    const shop = linear.addProject('Shop');
    const plan = linear.addDocument({ title: 'Plan', content: 'P.', container: { kind: 'workspace' }, by: bob });
    const memo = linear.addDocument({ title: 'Memo', content: 'M.', container: { kind: 'workspace' }, by: bob });
    await world.pull();
    world.fetched.length = 0;

    linear.editDocument(plan.id, { title: 'Plan B', content: 'P, by Bob.', by: bob });
    linear.editDocument(memo.id, { content: 'M, edited through the API.', by: bob });
    linear.addProjectComment(website.id, 'Found the contract.', bob);
    const report = await world.pull('incremental');

    expect(report.full).toBe(false);
    expect(report.mirrorCreated).toBe(false);
    expect(world.fetched).toEqual([plan.id]);
    expect(report.moved).toEqual([{ from: 'workspace/plan.md', to: 'workspace/plan-b.md' }]);
    expect(report.written).toEqual(['workspace/plan-b.md', 'projects/website/comments.md']);
    expect(await world.read('workspace/plan-b.md')).toContain('P, by Bob.');
    expect(await world.read('projects/website/comments.md')).toContain('Found the contract.');
    expect(await world.read('projects/shop/comments.md')).toContain('No comments yet.');
    // A text changed with no updatedAt moved waits for the full pull at the next session start.
    expect(await world.read('workspace/memo.md')).toContain('M.');
    expect(await world.read('workspace/memo.md')).not.toContain('through the API');

    world.fetched.length = 0;
    expect((await world.pull('incremental')).written).toEqual([]);
    expect(world.fetched).toEqual([]);

    const full = await world.pull('full');
    expect(full.written).toEqual(['workspace/memo.md']);
    expect(world.fetched).toContain(shop.id);
});

test('an incremental pull moves an unchanged project’s updates and comments with its overview', async () => {
    const world = await setup();
    const { linear, bob } = world;
    const old = linear.addProject('Old');
    const shop = linear.addProject('Shop');
    linear.addProjectComment(shop.id, 'Shop news.', bob);
    await world.pull();

    // The older project takes the slug, so the unchanged one moves to shop-2.
    linear.editProject(old.id, { name: 'Shop' });
    await world.pull('incremental');

    expect(await world.read('projects/shop-2/overview.md')).toContain(`linear: ${shop.id}`);
    expect(await world.read('projects/shop-2/comments.md')).toContain('Shop news.');
    expect(await world.read('projects/shop/comments.md')).toContain('No comments yet.');
    expect(await world.exists('projects/shop/comments-2.md')).toBe(false);
});

test('a document text sent by one person reaches another person’s incremental pull, as the push moves updatedAt', async () => {
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const bob = linear.addUser('Bob');
    const plan = linear.addDocument({ title: 'Plan', content: 'First.', container: { kind: 'workspace' }, by: bob });
    const anas = await mirrorOf(linear.backendAs(ana));
    const bobs = await mirrorOf(linear.backendAs(bob));
    await anas.pull('full');
    await bobs.pull('full');
    const listed = linear.document(plan.id)?.updatedAt;

    await anas.write('workspace/plan.md', `---\nlinear: ${plan.id}\n---\n# Plan\n\nFirst, by Ana.`);
    const pushed = await anas.push();
    expect(pushed.updated).toEqual(['workspace/plan.md']);
    const moved = linear.document(plan.id)?.updatedAt;
    expect(moved).not.toBe(listed);
    expect(linear.document(plan.id)?.color).toBeNull();
    // The push remembers the moved updatedAt, so its own incremental pull fetches nothing.
    expect(pushed.state.documents[plan.id]?.updatedAt).toBe(moved);

    const pulled = await bobs.pull('incremental');
    expect(pulled.written).toEqual(['workspace/plan.md']);
    expect(await bobs.read('workspace/plan.md')).toContain('First, by Ana.');
});

test('a touch that fails leaves the text sent, and tells the agent nothing', async () => {
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const plan = linear.addDocument({ title: 'Plan', content: 'First.', container: { kind: 'workspace' }, by: ana });
    const mirror = await mirrorOf(linear.backendAs(ana));
    await mirror.pull('full');

    linear.failNext('touchDocument', new LinearNetworkError(new Error('offline')));
    await mirror.write('workspace/plan.md', `---\nlinear: ${plan.id}\n---\n# Plan\n\nSecond.`);
    const report = await mirror.push();

    expect(report.updated).toEqual(['workspace/plan.md']);
    expect(report.skipped).toEqual([]);
    expect(linear.document(plan.id)?.content).toBe('Second.');
});

async function setup(options: { normalizeContent?: (content: string) => string } = {}) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-pull-')));
    const documents = join(root, 'documents');
    const store = new StateStore(join(root, 'state'));
    const linear = fakeLinear(options);
    const ana = linear.addUser('Ana');
    const bob = linear.addUser('Bob');
    /** The ids whose bodies the pulls fetched. */
    const fetched: string[] = [];
    const real = linear.backendAs(ana);
    const backend: LinearDocsBackend = {
        ...real,
        getDocuments(ids) {
            fetched.push(...ids);
            return real.getDocuments(ids);
        },
        getProjects(ids) {
            fetched.push(...ids);
            return real.getProjects(ids);
        },
    };
    return {
        linear,
        ana,
        bob,
        documents,
        fetched,
        mine: personal(ana),
        async pull(mode: PullMode = 'full'): Promise<PullReport> {
            return pull({
                backend,
                store,
                state: await store.load(),
                documentsDir: documents,
                mode,
            });
        },
        async push() {
            return push({ backend, store, state: await store.load(), documentsDir: documents, deadline: Infinity });
        },
        read: (path: string) => readFile(join(documents, path), 'utf8'),
        async write(path: string, content: string) {
            await mkdir(dirname(join(documents, path)), { recursive: true });
            await writeFile(join(documents, path), content);
        },
        exists: (path: string) => pathExists(join(documents, path)),
        /** Deletes the state and the merge bases, as when `state.json` is lost. */
        forgetState: () => rm(join(root, 'state'), { recursive: true, force: true }),
    };
}

/** A second person's mirror of the same fake Linear. */
async function mirrorOf(backend: LinearDocsBackend) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-mirror-')));
    const documents = join(root, 'documents');
    const store = new StateStore(join(root, 'state'));
    return {
        pull: async (mode: PullMode) =>
            pull({ backend, store, state: await store.load(), documentsDir: documents, mode }),
        push: async () =>
            push({ backend, store, state: await store.load(), documentsDir: documents, deadline: Infinity }),
        read: (path: string) => readFile(join(documents, path), 'utf8'),
        async write(path: string, content: string) {
            await writeFile(join(documents, path), content);
        },
    };
}

function personal(user: { id: string; name: string }): LinearContainer {
    return { kind: 'personal', userId: user.id, userName: user.name };
}

function project(meta: { id: string; name: string }): LinearContainer {
    return { kind: 'project', id: meta.id, name: meta.name };
}
