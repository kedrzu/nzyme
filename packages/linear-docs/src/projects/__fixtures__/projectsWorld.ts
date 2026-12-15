import { mkdtemp, readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeLinear } from '../../backend/fakeLinear.js';
import type { FakeLinearOptions } from '../../backend/fakeLinear.js';
import { StateStore } from '../../state/StateStore.js';
import { pull } from '../../sync/pull.js';
import type { PullMode } from '../../sync/pull.js';

/** A fake Linear with Ana, the viewer, and Bob, and Ana's mirror of it: what the project commands run against. */
export async function projectsWorld(options: FakeLinearOptions = {}) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-projects-')));
    const documents = join(root, 'documents');
    const store = new StateStore(join(root, 'state'));
    const linear = fakeLinear(options);
    const ana = linear.addUser('Ana');
    const bob = linear.addUser('Bob');
    const backend = linear.backendAs(ana);
    return {
        linear,
        ana,
        bob,
        backend,
        state: () => store.load(),
        pull: async (mode: PullMode) =>
            pull({ backend, store, state: await store.load(), documentsDir: documents, mode }),
        read: (path: string) => readFile(join(documents, path), 'utf8'),
    };
}
