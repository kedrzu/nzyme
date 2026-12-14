import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeLinear } from '../backend/fakeLinear.js';
import { LinearNetworkError } from '../backend/errors.js';
import { parseDocFile } from '../doc/codec.js';
import { addDocument, UnknownFolderError } from './addDocument.js';
import { pushDocument } from './pushDocument.js';
import { resolveWorkspace } from './resolveWorkspace.js';
import type { Workspace } from './resolveWorkspace.js';
import { syncOnce } from './syncOnce.js';

const LOCK_WAIT_MS = 1000;

test('a document added under a page folder is created as a page there, with its local keys kept', async () => {
    const world = await setup();

    const added = await addDocument({
        ...world.options,
        folder: 'workspace/meetings',
        title: 'Team meeting',
        text: 'Transcript.',
        extra: { fireflies: 'm-1' },
    });

    expect(added.path).toBe('workspace/meetings/team-meeting.md');
    expect(added.push).toMatchObject({ inLinear: true, document: { id: added.id } });
    expect(world.linear.document(added.id)).toMatchObject({ parentId: world.meetings.id, content: 'Transcript.' });
    const { doc } = parseDocFile(await readFile(join(world.workspace.documentsDir, added.path), 'utf8'), 'x');
    expect(doc).toMatchObject({ id: added.id, extra: { fireflies: 'm-1' } });
});

test('a name already taken gets the next free one; the other file is left alone', async () => {
    const world = await setup();
    const first = await addDocument({ ...world.options, folder: 'workspace/meetings', title: 'Sync', text: 'One.' });
    const second = await addDocument({ ...world.options, folder: 'workspace/meetings', title: 'Sync', text: 'Two.' });

    expect(second.path).toBe('workspace/meetings/sync-2.md');
    expect(world.linear.document(first.id)?.content).toBe('One.');
    expect(world.linear.document(second.id)?.content).toBe('Two.');
});

test('a folder that names no place in Linear is refused before anything is written', async () => {
    const world = await setup();

    await expect(
        addDocument({ ...world.options, folder: 'workspace/nowhere', title: 'Lost', text: 'Text.' }),
    ).rejects.toBeInstanceOf(UnknownFolderError);
    expect(await readdir(join(world.workspace.documentsDir, 'workspace'))).toEqual(['meetings.md']);
});

test('a create that fails is sent again under the same id, never as a second document', async () => {
    const world = await setup();
    world.linear.failNext('createDocument', new LinearNetworkError(new Error('offline')));

    const failed = addDocument({ ...world.options, folder: 'workspace/meetings', title: 'Call', text: 'Notes.' });
    await expect(failed).rejects.toBeInstanceOf(LinearNetworkError);
    const [name] = await readdir(join(world.workspace.documentsDir, 'workspace', 'meetings'));
    const path = `workspace/meetings/${name}`;
    const { doc } = parseDocFile(await readFile(join(world.workspace.documentsDir, path), 'utf8'), 'x');
    expect(doc.id).toBeString();

    const retried = await pushDocument({ ...world.options, path });
    expect(retried).toMatchObject({ inLinear: true, document: { id: doc.id } });
    expect(world.linear.document(doc.id ?? '')?.content).toBe('Notes.');
});

test('a file that is not sent says why', async () => {
    const world = await setup();
    const added = await addDocument({ ...world.options, folder: 'workspace/meetings', title: 'Plan', text: 'Text.' });
    world.linear.archiveDocument(added.id);
    await Bun.write(
        join(world.workspace.documentsDir, added.path),
        `${await readFile(join(world.workspace.documentsDir, added.path), 'utf8')}\nMore.`,
    );

    const result = await pushDocument({ ...world.options, path: added.path });
    expect(result).toMatchObject({ inLinear: true });
    expect(result.reason).toContain('archived');
});

async function setup() {
    const repo = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-add-')));
    await Bun.spawn(['git', '-C', repo, 'init', '-q']).exited;
    const workspace: Workspace | null = await resolveWorkspace({ cwd: repo });
    if (workspace == null) {
        throw new Error('No workspace');
    }
    const linear = fakeLinear();
    const ana = linear.addUser('Ana');
    const meetings = linear.addDocument({
        title: 'Meetings',
        content: 'Every meeting.',
        container: { kind: 'workspace' },
        by: ana,
    });
    const backend = linear.backendAs(ana);
    await syncOnce({ backend, workspace, steps: { pull: 'full' }, run: {} });
    return { linear, meetings, workspace, options: { backend, workspace, lockTimeoutMs: LOCK_WAIT_MS } };
}
