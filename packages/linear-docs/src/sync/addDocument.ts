import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { LinearDocsBackend } from '../backend/LinearDocsBackend.js';
import { serializeDocFile } from '../doc/codec.js';
import { pickFreeName, slugify } from '../doc/naming.js';
import { computeLayout } from '../layout/computeLayout.js';
import { LinearDocsBusyError, pushDocumentLocked } from './pushDocument.js';
import type { PushDocumentResult } from './pushDocument.js';
import type { Workspace } from './resolveWorkspace.js';

export interface AddDocumentOptions {
    backend: LinearDocsBackend;
    workspace: Workspace;
    /**
     * Where the document goes, as a folder relative to the documents folder: a container's (`private`, `workspace`, a
     * project's) or a document's page folder (`workspace/meetings` for a page of `workspace/meetings.md`).
     */
    folder: string;
    title: string;
    /** The Markdown body, without the title. */
    text: string;
    /** Local frontmatter keys, kept in the file and never sent. */
    extra?: Record<string, unknown>;
    /** How long to wait for a hook of another session to finish its run. */
    lockTimeoutMs: number;
}

export interface AddDocumentResult {
    /** The file written, relative to the documents folder. */
    path: string;
    /** The document's id, in the file before Linear was asked. */
    id: string;
    push: PushDocumentResult;
}

/** The folder names no place in Linear, or nothing has been pulled yet to tell. */
export class UnknownFolderError extends Error {
    constructor(readonly folder: string) {
        super(`\`${folder}/\` names no place in Linear a document can be created in; pull first, or pick another.`);
        this.name = 'UnknownFolderError';
    }
}

/**
 * Writes a new document's file into `folder` and sends it at once, for a program adding documents (an import): its id
 * is generated and recorded before the file is written, so a send that fails is retried under the same id by any later
 * push and never makes a second document. The file is named after the title, `-2`, `-3`… when taken, and never
 * overwrites one. Throws `UnknownFolderError` before writing anything when the folder names no container or page folder,
 * and `LinearDocsBusyError` when the sync lock stays held.
 */
export async function addDocument(options: AddDocumentOptions): Promise<AddDocumentResult> {
    const { workspace, folder } = options;
    const { store } = workspace;
    const lock = await store.lock({ timeoutMs: options.lockTimeoutMs });
    if (lock == null) {
        throw new LinearDocsBusyError();
    }
    try {
        const state = await store.load();
        const folders =
            state.viewer == null
                ? null
                : computeLayout({
                      viewer: state.viewer,
                      documents: Object.values(state.documents),
                      projects: Object.values(state.projects),
                  }).folders;
        if (folders?.get(folder) == null) {
            throw new UnknownFolderError(folder);
        }

        const id = crypto.randomUUID();
        state.pendingCreates.push(id);
        await store.save(state);

        const dir = join(workspace.documentsDir, folder);
        await mkdir(dir, { recursive: true });
        const content = serializeDocFile({ id, title: options.title, text: options.text, extra: options.extra ?? {} });
        const taken = new Set(await readdir(dir));
        for (;;) {
            const name = pickFreeName(slugify(options.title), taken, '.md');
            try {
                // `wx`: a file written since the folder was read is never overwritten.
                await writeFile(join(dir, name), content, { flag: 'wx' });
            } catch (error) {
                if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
                    taken.add(name);
                    continue;
                }
                throw error;
            }
            const path = `${folder}/${name}`;
            return { path, id, push: await pushDocumentLocked({ backend: options.backend, workspace, path }) };
        }
    } finally {
        await lock.release();
    }
}
