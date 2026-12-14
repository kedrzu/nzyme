import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { fakeLinear } from '../backend/fakeLinear.js';
import type { LinearContainer, LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { StateStore } from '../state/StateStore.js';
import { pull } from './pull.js';
import type { PullMode } from './pull.js';
import { push } from './push.js';

const TEXT = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
/** Every backend method that writes to Linear. */
const WRITES = new Set<keyof LinearDocsBackend>([
    'createDocument',
    'updateDocument',
    'touchDocument',
    'updateProject',
    'createProjectUpdate',
    'setProjectStatus',
    'createProjectComment',
]);

test('a change made in Linear meanwhile is merged in when the paragraphs differ, and the merge is sent', async () => {
    const world = await setup();
    const doc = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.pull();

    world.linear.editDocument(doc.id, { content: TEXT.replace('Third', 'Bob’s third'), by: world.bob });
    await world.write('workspace/plan.md', (await world.read('workspace/plan.md')).replace('First', 'Ana’s first'));
    const report = await world.push();

    const merged = 'Ana’s first paragraph.\n\nSecond paragraph.\n\nBob’s third paragraph.';
    expect(report.updated).toEqual(['workspace/plan.md']);
    expect(world.linear.document(doc.id)?.content).toBe(merged);
    expect(await world.read('workspace/plan.md')).toBe(`---\nlinear: ${doc.id}\n---\n# Plan\n\n${merged}`);
    expect(report.rewritten).toEqual(['workspace/plan.md']);
});

test('a change made in Linear between the send and the touch reaches the file, not hidden behind the newer updatedAt', async () => {
    const world = await setup();
    const doc = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.pull();
    const backend = world.linear.backendAs(world.ana);
    const racing: LinearDocsBackend = {
        ...backend,
        async touchDocument(params) {
            world.linear.editDocument(doc.id, {
                content: TEXT.replace('First', 'Ana’s first').replace('Third', 'Bob’s third'),
                by: world.bob,
            });
            return await backend.touchDocument(params);
        },
    };

    await world.write('workspace/plan.md', (await world.read('workspace/plan.md')).replace('First', 'Ana’s first'));
    const report = await world.push(racing);

    const both = 'Ana’s first paragraph.\n\nSecond paragraph.\n\nBob’s third paragraph.';
    expect(report.rewritten).toEqual(['workspace/plan.md']);
    expect(await world.read('workspace/plan.md')).toBe(`---\nlinear: ${doc.id}\n---\n# Plan\n\n${both}`);
    expect((await world.push()).updated).toEqual([]);
});

test('an overlapping change leaves conflict markers in the file and sends nothing until they are gone', async () => {
    const world = await setup();
    const doc = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.pull();

    world.linear.editDocument(doc.id, { content: TEXT.replace('Second', 'Bob’s second'), by: world.bob });
    await world.write('workspace/plan.md', (await world.read('workspace/plan.md')).replace('Second', 'Ana’s second'));
    const report = await world.push();

    expect(report.conflicts).toEqual(['workspace/plan.md']);
    const file = await world.read('workspace/plan.md');
    expect(file).toContain(
        '<<<<<<< local\nAna’s second paragraph.\n=======\nBob’s second paragraph.\n>>>>>>> Linear (Bob)',
    );
    expect(world.linear.document(doc.id)?.content).toBe(TEXT.replace('Second', 'Bob’s second'));
    expect((await world.push()).conflicts).toEqual(['workspace/plan.md']);

    await world.write(
        'workspace/plan.md',
        file.replace(/<<<<<<< local\n.*\n=======\n.*\n>>>>>>> Linear \(Bob\)/, 'Both seconds.'),
    );
    const resolved = await world.push();
    expect(resolved.updated).toEqual(['workspace/plan.md']);
    expect(world.linear.document(doc.id)?.content).toBe(TEXT.replace('Second paragraph.', 'Both seconds.'));
});

test('a new file creates its document in the container its folder names, as a page under a document’s folder', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website');
    const brief = world.linear.addDocument({
        title: 'Brief',
        content: 'B.',
        container: project(website),
        by: world.bob,
    });
    await world.pull();

    await world.write('private/idea.md', '# My idea\n\nKeep it private.\n');
    await world.write('projects/website/brief/details.md', 'No heading here.\n');
    const report = await world.push();

    expect(report.created.toSorted()).toEqual(['private/idea.md', 'projects/website/brief/details.md']);
    const idea = world.linear.document(world.state().pendingIdOf('private/idea.md'));
    expect(idea).toMatchObject({
        title: 'My idea',
        content: 'Keep it private.\n',
        container: world.mine,
        parentId: null,
    });
    const details = world.linear.document(world.state().pendingIdOf('projects/website/brief/details.md'));
    expect(details).toMatchObject({ title: 'details', parentId: brief.id, container: project(website) });
    expect(await world.read('private/idea.md')).toBe(`---\nlinear: ${idea?.id}\n---\n# My idea\n\nKeep it private.\n`);

    // Sent once: a second push finds nothing to do.
    const again = await world.push();
    expect(again.created).toEqual([]);
    expect(again.updated).toEqual([]);
});

test('a create whose answer was lost is retried under the id written into the file, never making a second document', async () => {
    const world = await setup();
    await world.pull();
    await world.write('private/idea.md', '# Idea\n\nText.\n');
    const lost = world.linear.backendAs(world.ana);
    const backend: LinearDocsBackend = {
        ...lost,
        async createDocument(params) {
            await lost.createDocument(params);
            throw new Error('connection reset');
        },
    };
    await expect(world.push(backend)).rejects.toThrow('connection reset');
    const id = (await world.read('private/idea.md')).match(/linear: (\S+)/)?.[1];

    const report = await world.push();

    expect(report.created).toEqual(['private/idea.md']);
    expect(world.linear.requests.filter(method => method === 'createDocument')).toHaveLength(2);
    expect(world.linear.document(id ?? '')?.title).toBe('Idea');
    expect((await world.pull()).written).toEqual([]);
});

test('a create whose answer was lost and whose file was edited since sends the edit on the retry', async () => {
    const world = await setup();
    await world.pull();
    await world.write('private/idea.md', '# Idea\n\nText.\n');
    const lost = world.linear.backendAs(world.ana);
    await expect(
        world.push({
            ...lost,
            async createDocument(params) {
                await lost.createDocument(params);
                throw new Error('connection reset');
            },
        }),
    ).rejects.toThrow('connection reset');
    const id = (await world.read('private/idea.md')).match(/linear: (\S+)/)?.[1] ?? '';
    await world.write('private/idea.md', `---\nlinear: ${id}\n---\n# Idea\n\nText, edited after the lost answer.\n`);

    const report = await world.push();

    expect(report.created).toEqual(['private/idea.md']);
    expect(report.updated).toEqual(['private/idea.md']);
    expect(world.linear.document(id)?.content).toBe('Text, edited after the lost answer.\n');
    expect(await world.read('private/idea.md')).toContain('Text, edited after the lost answer.');
});

test('a new page under a document created in the same push goes into that document', async () => {
    const world = await setup();
    await world.pull();
    await world.write('private/idea.md', '# Idea\n\nThe idea.\n');
    await world.write('private/idea/details.md', '# Details\n\nThe details.\n');

    const report = await world.push();

    expect(report.created).toEqual(['private/idea.md', 'private/idea/details.md']);
    const idea = world.state().pendingIdOf('private/idea.md');
    expect(world.linear.document(world.state().pendingIdOf('private/idea/details.md'))?.parentId).toBe(idea);
});

test('a create whose lost answer a pull found in Linear never lends its id to a later new file at the same path', async () => {
    const world = await setup();
    await world.pull();
    await world.write('private/draft.md', '# Idea\n\nText.\n');
    const lost = world.linear.backendAs(world.ana);
    await expect(
        world.push({
            ...lost,
            async createDocument(params) {
                await lost.createDocument(params);
                throw new Error('connection reset');
            },
        }),
    ).rejects.toThrow('connection reset');
    const ideaId = (await world.read('private/draft.md')).match(/linear: (\S+)/)?.[1] ?? '';
    // The first pull adopts the file, the second moves it where Linear's title puts it.
    await world.pull();
    expect((await world.pull()).moved).toEqual([{ from: 'private/draft.md', to: 'private/idea.md' }]);

    await world.write('private/draft.md', '# Another\n\nOther text.\n');
    const report = await world.push();

    expect(report.created).toEqual(['private/draft.md']);
    const anotherId = (await world.read('private/draft.md')).match(/linear: (\S+)/)?.[1] ?? '';
    expect(anotherId).not.toBe(ideaId);
    expect(world.linear.document(ideaId)?.content).toBe('Text.\n');
    expect(world.linear.document(anotherId)?.content).toBe('Other text.\n');
    expect(await world.read('private/idea.md')).toContain('Text.');
    expect(report.state.pendingCreates).toEqual([]);
});

test('files that must not be sent are reported and leave Linear untouched', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website');
    world.linear.addProjectUpdate(website.id, 'On track.', world.bob);
    const doc = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    const gone = world.linear.addDocument({
        title: 'Gone',
        content: 'G.',
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.pull();
    world.linear.archiveDocument(gone.id);
    const before = world.linear.requests.length;

    await world.write('workspace/plan.md', `---\nlinear: ${doc.id}\n---\n# Plan\n`);
    await world.write('workspace/copy.md', `---\nlinear: ${doc.id}\n---\n# Copy\n\nCopied.`);
    await world.write('workspace/typo.md', '---\nlinear: not-a-known-id\n---\n# Typo\n\nT.');
    await world.write('workspace/marked.md', '# Marked\n\n<<<<<<< local\na\n=======\nb\n>>>>>>> Linear (Bob)\n');
    await world.write('teams/NEW/note.md', '# Note\n\nN.');
    await world.write('projects/website/updates.md', 'my own update');
    await world.write('projects/website/comments.md', 'my own comment');
    await world.write('workspace/gone.md', `---\nlinear: ${gone.id}\n---\n# Gone\n\nEdited.`);
    await world.write('workspace/skeleton.md', '# Skeleton\n');
    const report = await world.push();

    const reasons = new Map(report.skipped.map(skip => [skip.path, skip.reason]));
    expect(reasons.get('workspace/plan.md')).toContain('The text is empty');
    expect(reasons.get('workspace/skeleton.md')).toContain('The text is empty');
    expect(await world.read('workspace/skeleton.md')).toBe('# Skeleton\n');
    expect(reasons.get('workspace/copy.md')).toContain('same `linear:` id as `workspace/plan.md`');
    expect(reasons.get('workspace/typo.md')).toContain('does not know the Linear record not-a-known-id');
    expect(reasons.get('teams/NEW/note.md')).toContain('`teams/NEW/` names no Linear container');
    expect(reasons.get('projects/website/updates.md')).toContain('read-only');
    expect(reasons.get('projects/website/comments.md')).toContain('read-only');
    expect(reasons.get('workspace/gone.md')).toContain('archived in Linear');
    expect(report.conflicts).toEqual(['workspace/marked.md']);
    expect(report.created).toEqual([]);
    expect(report.updated).toEqual([]);
    const writes = world.linear.requests.slice(before).filter(method => WRITES.has(method));
    expect(writes).toEqual([]);
    expect(await world.read('workspace/gone.md')).toContain('Edited.');
});

test('an `outline:` key stays in the file and never reaches Linear', async () => {
    const world = await setup();
    const doc = world.linear.addDocument({
        title: 'Plan',
        content: TEXT,
        container: { kind: 'workspace' },
        by: world.bob,
    });
    await world.pull();

    await world.write('workspace/plan.md', `---\nlinear: ${doc.id}\noutline: 3f2c9a4e\n---\n# Plan\n\nNew text.`);
    await world.write('private/old.md', '---\noutline: 77aa\n---\n# Old\n\nFrom Outline.');
    await world.push();

    expect(world.linear.document(doc.id)?.content).toBe('New text.');
    const created = world.linear.document(world.state().pendingIdOf('private/old.md'));
    expect(created?.content).toBe('From Outline.');
    expect(await world.read('workspace/plan.md')).toBe(
        `---\nlinear: ${doc.id}\noutline: 3f2c9a4e\n---\n# Plan\n\nNew text.`,
    );
    expect(await world.read('private/old.md')).toContain('outline: 77aa');
});

test('a project’s overview round-trips: an edit is sent, merged with a change made in Linear, and settles', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website', { content: TEXT });
    await world.pull();
    const overview = 'projects/website/overview.md';

    world.linear.editProject(website.id, { content: TEXT.replace('Third', 'Bob’s third') });
    await world.write(overview, (await world.read(overview)).replace('First', 'Ana’s first'));
    const report = await world.push();

    const merged = 'Ana’s first paragraph.\n\nSecond paragraph.\n\nBob’s third paragraph.';
    expect(report.updated).toEqual([overview]);
    expect(report.skipped).toEqual([]);
    expect(world.linear.project(website.id)?.content).toBe(merged);
    expect(await world.read(overview)).toBe(`---\nlinear: ${website.id}\n---\n# Website\n\n${merged}`);
    expect(report.state.projects[website.id]?.updatedAt).toBe(world.linear.project(website.id)?.updatedAt);

    const pulled = await world.pull('incremental');
    expect(pulled.written).toEqual([]);
    expect(await world.read(overview)).toBe(`---\nlinear: ${website.id}\n---\n# Website\n\n${merged}`);
});

test('a heading changed in an overview sends the text, never renames the project, and says so', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website', { content: TEXT });
    await world.pull();
    const overview = 'projects/website/overview.md';

    await world.write(overview, `---\nlinear: ${website.id}\n---\n# Shop\n\n${TEXT.replace('First', 'New first')}`);
    const report = await world.push();

    expect(world.linear.project(website.id)?.name).toBe('Website');
    expect(world.linear.project(website.id)?.content).toBe(TEXT.replace('First', 'New first'));
    expect(await world.read(overview)).toContain('# Website\n');
    expect(report.skipped).toHaveLength(1);
    expect(report.skipped[0]?.reason).toContain('A project is never renamed through its overview');
});

test('an overlapping overview change leaves conflict markers and sends nothing', async () => {
    const world = await setup();
    const website = world.linear.addProject('Website', { content: TEXT });
    await world.pull();
    const overview = 'projects/website/overview.md';
    const before = world.linear.requests.length;

    world.linear.editProject(website.id, { content: TEXT.replace('Second', 'Bob’s second') });
    await world.write(overview, (await world.read(overview)).replace('Second', 'Ana’s second'));
    const report = await world.push();

    expect(report.conflicts).toEqual([overview]);
    expect(await world.read(overview)).toContain('<<<<<<< local\nAna’s second paragraph.');
    expect(world.linear.project(website.id)?.content).toBe(TEXT.replace('Second', 'Bob’s second'));
    expect(world.linear.requests.slice(before).filter(method => WRITES.has(method))).toEqual([]);
});

async function setup() {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-push-')));
    const documents = join(root, 'documents');
    const store = new StateStore(join(root, 'state'));
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const bob = linear.addUser('Bob');
    const backend = linear.backendAs(ana);
    let lastState = await store.load();
    const read = (path: string) => readFile(join(documents, path), 'utf8');
    return {
        linear,
        ana,
        bob,
        mine: { kind: 'personal', userId: ana.id, userName: ana.name } satisfies LinearContainer,
        async pull(mode: PullMode = 'full') {
            const report = await pull({
                backend,
                store,
                state: await store.load(),
                documentsDir: documents,
                mode,
            });
            lastState = report.state;
            return report;
        },
        async push(using: LinearDocsBackend = backend) {
            const report = await push({
                backend: using,
                store,
                state: await store.load(),
                documentsDir: documents,
                deadline: Infinity,
            });
            lastState = report.state;
            return report;
        },
        /** The id the sync gave the file at `path`. */
        state: () => ({
            pendingIdOf: (path: string) => Object.values(lastState.files).find(file => file.path === path)?.id ?? '',
        }),
        read,
        async write(path: string, content: string) {
            await mkdir(dirname(join(documents, path)), { recursive: true });
            await writeFile(join(documents, path), content);
        },
    };
}

function project(meta: { id: string; name: string }): LinearContainer {
    return { kind: 'project', id: meta.id, name: meta.name };
}
