/**
 * Live check of the sync against the real Linear API: what the fake backend in the tests assumes about Linear. Not
 * part of `bun run test`.
 *
 * Creates one private document (its container the viewer's own) and a page under it, both titled
 * `[linear-docs live check] …`, edits them, races an edit made "in Linear", archives the page in Linear, and deletes
 * both at the end. Given a project, it also edits the project's overview and puts the original back, adds a comment
 * and deletes it, and asks for a project update, which must be refused before anything is written (the project should
 * be `Perpetual`, or not led by the viewer): no update is ever posted, as it notifies. Every write goes through
 * `guarded`, which refuses any record the check did not create or name; the workspace's other records are only read,
 * into a temporary folder removed at the end. Tokens are never printed.
 *
 * The product supplies the sign-in, as only it knows where it is kept:
 *
 * ```ts
 * import { runLiveCheck } from '@nzyme/linear-docs/scripts/liveCheck.ts';
 * const ok = await runLiveCheck({ authorization: async () => `Bearer ${await auth.get()}` });
 * ```
 */
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { requestLinearGraphql } from '@nzyme/linear/utils/requestLinearGraphql.js';

import { createGraphqlBackend } from '../src/backend/createGraphqlBackend.js';
import type { LinearDocsBackend } from '../src/backend/LinearDocsBackend.js';
import { slugify } from '../src/doc/naming.js';
import { runHook } from '../src/hook/hook.js';
import type { HookEvent } from '../src/hook/hook.js';
import { postProjectComment } from '../src/projects/postProjectComment.js';
import { postProjectUpdate } from '../src/projects/postProjectUpdate.js';
import { StateStore } from '../src/state/StateStore.js';

export interface RunLiveCheckOptions {
    /** The `Authorization` header value: `Bearer <token>` of a sign-in with the `write` scope. */
    authorization: () => Promise<string>;
    /** Receives each result line; `console.log` by default. */
    log?: (line: string) => void;
    /**
     * The id of a project whose overview the check may change and put back, and on which it may comment; best one that
     * is `Perpetual` or not led by the viewer, so the update the check asks for is refused for the right reason.
     * Without it, the project checks are skipped.
     */
    project?: string;
}

const SAMPLE = [
    'First paragraph, written by the check.',
    '',
    '* star bullet',
    '* second star bullet',
    '',
    '1. first',
    '2. second',
    '',
    '| Name | Value |',
    '|---|---|',
    '| Zażółć | gęślą jaźń |',
    '',
    '__bold underscores__ and *italic star*',
    '',
    '```ts',
    'const x: number = 1;',
    '```',
    '',
    'Third paragraph, the one "Linear" edits.',
    '',
].join('\n');

/** Runs every check; returns whether all passed. Cleans up what it created even when a check fails. */
export async function runLiveCheck(options: RunLiveCheckOptions): Promise<boolean> {
    const log = options.log ?? console.log;
    const created = new Set<string>();
    const results: boolean[] = [];
    const expectThat = (passed: boolean, check: string, detail = '') => {
        results.push(passed);
        log(`${passed ? 'PASS' : 'FAIL'} ${check}${detail === '' ? '' : `: ${detail}`}`);
    };
    const info = (check: string, detail: string) => log(`INFO ${check}: ${detail}`);

    const real = createGraphqlBackend({ authorization: options.authorization });
    const guard: Guard = { created, project: options.project, comments: new Set(), refusedWrites: 0 };
    const backend = guarded(real, guard);
    let overviewToRestore: string | null = null;
    const repo = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-live-')));
    const documents = join(repo, 'documents');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const title = `[linear-docs live check] ${stamp}`;
    let clock = Date.now();
    let viewerId: string | null = null;

    try {
        await git(repo, 'init', '-q');
        const viewer = await real.viewer();
        viewerId = viewer.id;
        info('viewer', `${viewer.name} (${viewer.id})`);

        // 1. A new file in private/ creates a private document; the id is in the file first.
        const draft = `private/check-${stamp}.md`;
        await write(draft, `# ${title}\n\n${SAMPLE}`);
        await hook('post-tool-use', { tool_input: { file_path: join(documents, draft) } });
        const id = /^linear: (\S+)$/m.exec(await read(draft))?.[1];
        expectThat(
            id != null && created.has(id),
            'a new file in private/ creates a document, its id written into the file',
        );
        if (id == null) {
            return false;
        }
        const [made] = await real.getDocuments([id]);
        expectThat(
            made?.container.kind === 'personal' && made.container.userId === viewer.id,
            'the document is private to the viewer',
            JSON.stringify(made?.container),
        );
        const sentBody = SAMPLE;
        info(
            'Markdown normalisation',
            made?.content === sentBody
                ? 'none: Linear stored the body as sent'
                : `changed: ${JSON.stringify(made?.content)}`,
        );

        // 2. The listing returns the viewer's own private document; a pull puts it at its derived path.
        const listed = await real.listDocuments();
        expectThat(
            listed.some(document => document.id === id),
            '`documents` lists the viewer’s own private document',
        );
        info(
            'documents listed',
            `${listed.length}; containers: ${countBy(listed.map(document => document.container.kind))}`,
        );
        await hook('session-start');
        const path = `private/${slugify(title)}.md`;
        const pulled = await readIfExists(path);
        expectThat(pulled != null && pulled.includes(`linear: ${id}`), 'a pull renames the file after its title', path);
        expectThat(
            pulled === `---\nlinear: ${id}\n---\n# ${title}\n\n${made?.content ?? ''}`,
            'the file holds Linear’s body',
        );
        const index = await readIfExists('INDEX.md');
        expectThat(
            index?.includes(`| \`${path}\` | ${title.replaceAll('|', '\\|')} | document | Private |`) === true,
            'INDEX.md lists it',
        );

        // 3. A page: a new file in the folder named like the document.
        const pagePath = `private/${slugify(title)}/page.md`;
        await write(pagePath, `# ${title} page\n\nA page.\n`);
        await hook('post-tool-use', { tool_input: { file_path: join(documents, pagePath) } });
        const pageId = /^linear: (\S+)$/m.exec((await readIfExists(pagePath)) ?? '')?.[1];
        const [page] = pageId == null ? [] : await real.getDocuments([pageId]);
        expectThat(
            page?.parentId === id,
            'a file in the document’s folder becomes its page',
            JSON.stringify(page?.container),
        );

        // 4. An edit is sent by the post-edit hook, and its updatedAt moved; push then pull leaves the file unchanged.
        const [beforeEdit] = await real.getDocuments([id]);
        await write(
            path,
            (await read(path)).replace('First paragraph, written by the check.', 'First paragraph, edited.'),
        );
        await hook('post-tool-use', { tool_input: { file_path: join(documents, path) } });
        const [edited] = await real.getDocuments([id]);
        expectThat(edited?.content.includes('First paragraph, edited.') === true, 'the post-edit hook sends the edit');
        const afterPush = await read(path);
        clock += 20 * 60 * 1000;
        await hook('prompt');
        expectThat((await read(path)) === afterPush, 'a pull right after the push leaves the file unchanged');
        const [again] = await real.getDocuments([id]);
        expectThat(
            again != null && beforeEdit != null && again.updatedAt > beforeEdit.updatedAt,
            'the push moves the document’s updatedAt',
            `${beforeEdit?.updatedAt} → ${again?.updatedAt}`,
        );
        expectThat(
            again?.color === beforeEdit?.color,
            'the push puts the document’s colour back',
            `${beforeEdit?.color} → ${again?.color}`,
        );
        const remembered = (await store().load()).documents[id]?.updatedAt;
        expectThat(
            remembered === again?.updatedAt,
            'the state remembers the moved updatedAt, so an incremental pull does not fetch it again',
            `${remembered} / ${again?.updatedAt}`,
        );

        // 5. A concurrent edit in Linear to another paragraph merges with the local edit.
        await real.updateDocument({
            id,
            title,
            content: (again?.content ?? '').replace(
                'Third paragraph, the one "Linear" edits.',
                'Third paragraph, edited in Linear.',
            ),
        });
        const [racing] = await real.getDocuments([id]);
        info(
            'after the edit in Linear',
            JSON.stringify({
                before: again?.updatedAt,
                after: racing?.updatedAt,
                applied: racing?.content.includes('edited in Linear'),
            }),
        );
        await write(
            path,
            (await read(path)).replace('First paragraph, edited.', 'First paragraph, edited again here.'),
        );
        await hook('stop');
        const [merged] = await real.getDocuments([id]);
        expectThat(
            merged?.content.includes('First paragraph, edited again here.') === true &&
                merged.content.includes('Third paragraph, edited in Linear.'),
            'the stop merges a concurrent Linear edit and sends both',
            JSON.stringify({ linear: merged?.content, file: await read(path) }),
        );
        expectThat(!(await read(path)).includes('<<<<<<<'), 'the merge left no conflict markers');

        // 6. Archived in Linear: the next full pull removes the file.
        if (pageId != null) {
            await archive(pageId);
            await hook('session-start');
            expectThat(
                (await readIfExists(pagePath)) == null,
                'a page archived in Linear is removed by the next full pull',
            );
        }

        if (options.project == null) {
            info('project checks', 'skipped: no project given');
        } else {
            await checkProject(options.project);
        }
    } catch (error) {
        expectThat(
            false,
            'the check ran to the end',
            error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error',
        );
    } finally {
        for (const id of created) {
            await cleanUp(`deleted document ${id}`, () => archive(id));
        }
        for (const id of guard.comments) {
            await cleanUp(`deleted comment ${id}`, () => deleteComment(id));
        }
        const original = overviewToRestore;
        if (original != null && options.project != null) {
            const project = options.project;
            await cleanUp(`put back the overview of ${project}`, () => restoreOverview(project, original));
        }
        await rm(repo, { recursive: true, force: true });
    }
    return results.every(Boolean);

    /** The overview round-trip, a comment created and deleted, and an update refused before any write. */
    async function checkProject(projectId: string) {
        const [project] = await real.getProjects([projectId]);
        if (project == null) {
            expectThat(false, 'the project to check exists', projectId);
            return;
        }
        info(
            'project',
            `${project.name}; lead ${project.leadId === viewerId ? 'the viewer' : (project.leadId ?? 'none')}; ` +
                `labels ${project.labels.join(', ') || 'none'}`,
        );
        const overviewPath = (await store().load()).files[projectId]?.path;
        if (overviewPath == null) {
            expectThat(false, 'the pull mirrors the project’s overview');
            return;
        }

        // 7. An overview edit round-trips; Linear moves the project's updatedAt with its overview.
        const pulledOverview = await read(overviewPath);
        overviewToRestore = project.content;
        await write(overviewPath, `${pulledOverview.trimEnd()}\n\nLive check paragraph ${stamp}.\n`);
        await hook('post-tool-use', { tool_input: { file_path: join(documents, overviewPath) } });
        const [sent] = await real.getProjects([projectId]);
        expectThat(
            sent?.content.includes(`Live check paragraph ${stamp}.`) === true,
            'the post-edit hook sends an overview edit',
        );
        expectThat(
            sent != null && sent.updatedAt > project.updatedAt,
            'an overview sent moves the project’s updatedAt',
            `${project.updatedAt} → ${sent?.updatedAt}`,
        );
        info(
            'overview normalisation',
            sent?.content === `${(project.content.trimEnd() + '\n\n').trimStart()}Live check paragraph ${stamp}.`
                ? 'none'
                : JSON.stringify(sent?.content),
        );
        const afterPush = await read(overviewPath);
        clock += 2 * 60 * 1000;
        await hook('prompt');
        expectThat(
            (await read(overviewPath)) === afterPush,
            'a pull right after the overview push leaves it unchanged',
        );

        await restoreOverview(projectId, project.content);
        overviewToRestore = null;
        const [restored] = await real.getProjects([projectId]);
        expectThat(
            restored?.content === project.content,
            'the overview is back as it was',
            JSON.stringify(restored?.content),
        );
        clock += 2 * 60 * 1000;
        await hook('prompt');
        expectThat((await read(overviewPath)) === pulledOverview, 'an incremental pull brings the restored overview');

        // 8. A comment on the project shows in comments.md on the next pull; deleted, it leaves at the next full one.
        const commentsPath = overviewPath.replace(/overview\.md$/, 'comments.md');
        const text = `[linear-docs live check] ${stamp}: a comment, deleted right away.`;
        const { comment } = await postProjectComment({
            backend,
            state: await store().load(),
            project: projectId,
            text,
        });
        clock += 2 * 60 * 1000;
        await hook('prompt');
        expectThat(
            (await readIfExists(commentsPath))?.includes(comment.url) === true,
            'a project comment shows in comments.md on the next pull',
        );
        await deleteComment(comment.id);
        guard.comments.delete(comment.id);
        await hook('session-start');
        expectThat(
            (await readIfExists(commentsPath))?.includes(comment.url) === false,
            'a deleted comment leaves comments.md at the next full pull',
        );

        // 9. An update on a project the viewer may not report on is refused before anything is written.
        const refusal = await postProjectUpdate({
            backend,
            state: await store().load(),
            project: projectId,
            text: `[linear-docs live check] ${stamp}: never posted.`,
            health: 'onTrack',
        }).then(
            () => 'posted',
            (error: unknown) => (error instanceof Error ? error.message : 'unknown error'),
        );
        expectThat(
            refusal.startsWith('No update posted') && guard.refusedWrites === 0,
            '`docs update` refuses before any write',
            refusal,
        );
    }

    async function restoreOverview(projectId: string, content: string) {
        // An empty overview is ignored by Linear; a lone line break clears it.
        await backend.updateProject({ id: projectId, content: content === '' ? '\n' : content });
    }

    async function cleanUp(what: string, work: () => Promise<void>) {
        try {
            await work();
            log(`CLEANUP ${what}`);
        } catch (error) {
            log(`CLEANUP FAILED: ${what}: ${error instanceof Error ? error.message : 'unknown error'}; do it by hand`);
        }
    }

    function store() {
        return new StateStore(join(repo, '.git', 'linear-docs'));
    }

    function hook(event: HookEvent, input: Record<string, unknown> = {}) {
        return runHook({
            event,
            input: JSON.stringify({ cwd: repo, session_id: 'live-check', ...input }),
            cwd: repo,
            commandHint: 'docs',
            // The hook's clock is moved by hand past the prompt's throttle, so its deadline would not match real time.
            createBackend: () => backend,
            now: () => clock,
        }).then(async output => {
            if (output !== '') {
                log(`HOOK ${event}: ${output}`);
            }
            const failures = join(store().dir, 'hook.log');
            const logged = await readFile(failures, 'utf8').catch(() => null);
            if (logged != null) {
                log(`HOOK FAILURE ${logged}`);
                await rm(failures, { force: true });
            }
            return output;
        });
    }

    async function archive(id: string) {
        if (!created.has(id)) {
            throw new Error(`Refusing to delete ${id}: the check did not create it`);
        }
        await mutate('documentDelete', id);
    }

    async function deleteComment(id: string) {
        if (!guard.comments.has(id)) {
            throw new Error(`Refusing to delete comment ${id}: the check did not create it`);
        }
        await mutate('commentDelete', id);
    }

    async function mutate(mutation: 'documentDelete' | 'commentDelete', id: string) {
        const response = await requestLinearGraphql({
            authorization: await options.authorization(),
            query: `mutation ($id: String!) { ${mutation}(id: $id) { success } }`,
            variables: { id },
        });
        if (!response.ok || response.errors.length > 0) {
            throw new Error(`${mutation} answered ${response.status}: ${response.errors.join('; ')}`);
        }
    }

    async function write(path: string, content: string) {
        await mkdir(dirname(join(documents, path)), { recursive: true });
        await writeFile(join(documents, path), content);
    }

    function read(path: string) {
        return readFile(join(documents, path), 'utf8');
    }

    async function readIfExists(path: string) {
        try {
            return await read(path);
        } catch {
            return null;
        }
    }
}

/** What the guarded backend lets the check write, and what it refused. */
interface Guard {
    /** The documents the check created. */
    created: Set<string>;
    /** The project whose overview the check may change and on which it may comment. */
    project: string | undefined;
    /** The comments the check created. */
    comments: Set<string>;
    /** Writes the guard refused: a project update or status, which the check never makes. */
    refusedWrites: number;
}

/**
 * The backend with every write refused unless it is a create the check makes, a change of a document it made, or an
 * overview change or a comment on the project it was given. Project updates and statuses are always refused.
 */
function guarded(backend: LinearDocsBackend, guard: Guard): LinearDocsBackend {
    const { created } = guard;
    return {
        ...backend,
        async createDocument(params) {
            const { placement } = params;
            const allowed =
                (placement.kind === 'page' && created.has(placement.parentId)) ||
                (placement.kind === 'container' &&
                    placement.container.kind === 'personal' &&
                    params.title.startsWith('[linear-docs live check]'));
            if (!allowed) {
                throw new Error(`Refusing to create "${params.title}": not the check's own document`);
            }
            created.add(params.id);
            return await backend.createDocument(params);
        },
        async updateDocument(params) {
            if (!created.has(params.id)) {
                throw new Error(`Refusing to update ${params.id}: the check did not create it`);
            }
            return await backend.updateDocument(params);
        },
        async touchDocument(params) {
            if (!created.has(params.id)) {
                throw new Error(`Refusing to touch ${params.id}: the check did not create it`);
            }
            return await backend.touchDocument(params);
        },
        async updateProject(params) {
            if (params.id !== guard.project) {
                throw new Error(`Refusing to change the overview of ${params.id}: not the project the check was given`);
            }
            return await backend.updateProject(params);
        },
        async createProjectComment(params) {
            if (params.projectId !== guard.project) {
                throw new Error(`Refusing to comment on ${params.projectId}: not the project the check was given`);
            }
            const comment = await backend.createProjectComment(params);
            guard.comments.add(comment.id);
            return comment;
        },
        createProjectUpdate() {
            guard.refusedWrites += 1;
            return Promise.reject(
                new Error('Refusing to post a project update: it notifies, and the check never posts one'),
            );
        },
        setProjectStatus() {
            guard.refusedWrites += 1;
            return Promise.reject(new Error('Refusing to set a project status: the check never does'));
        },
    };
}

function countBy(values: string[]) {
    const counts = new Map<string, number>();
    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts].map(([value, count]) => `${value} ${count}`).join(', ');
}

async function git(cwd: string, ...args: string[]) {
    await Bun.spawn(['git', '-C', cwd, ...args], { stdout: 'ignore', stderr: 'ignore' }).exited;
}
