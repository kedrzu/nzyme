/**
 * Live check of the sync against the real Linear API: what the fake backend in the tests assumes about Linear. Not
 * part of `bun run test`.
 *
 * Creates one private document (its container the viewer's own) and a page under it, both titled
 * `[linear-docs live check] …`, edits them, races an edit made "in Linear", archives the page in Linear, and trashes
 * both at the end. Every write goes through `guarded`, which refuses any document the check did not create; the
 * workspace's other documents are only read, into a temporary folder removed at the end. Tokens are never printed.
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
import { StateStore } from '../src/state/StateStore.js';

export interface RunLiveCheckOptions {
    /** The `Authorization` header value: `Bearer <token>` of a sign-in with the `write` scope. */
    authorization: () => Promise<string>;
    /** Receives each result line; `console.log` by default. */
    log?: (line: string) => void;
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
    const backend = guarded(real, created);
    const repo = await realpath(await mkdtemp(join(tmpdir(), 'linear-docs-live-')));
    const documents = join(repo, 'documents');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const title = `[linear-docs live check] ${stamp}`;
    let clock = Date.now();

    try {
        await git(repo, 'init', '-q');
        const viewer = await real.viewer();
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

        // 2. The listing returns the viewer's own private document; a full pull puts it at its derived path.
        const listed = await real.listDocuments({});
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

        // 4. An edit is sent by the post-edit hook; push then pull leaves the file unchanged.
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
            again?.updatedAt === edited?.updatedAt,
            'updatedAt read back equals the one the update returned',
            `${edited?.updatedAt} / ${again?.updatedAt}`,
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
            clock += 20 * 60 * 1000;
            await hook('prompt');
            expectThat(
                (await readIfExists(pagePath)) == null,
                'a page archived in Linear is removed by the next full pull',
            );
        }
    } catch (error) {
        expectThat(
            false,
            'the check ran to the end',
            error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error',
        );
    } finally {
        for (const id of created) {
            try {
                await archive(id);
                log(`CLEANUP trashed ${id}`);
            } catch (error) {
                log(
                    `CLEANUP FAILED for ${id}: ${error instanceof Error ? error.message : 'unknown error'}; trash it by hand`,
                );
            }
        }
        await rm(repo, { recursive: true, force: true });
    }
    return results.every(Boolean);

    function hook(event: HookEvent, input: Record<string, unknown> = {}) {
        return runHook({
            event,
            input: JSON.stringify({ cwd: repo, session_id: 'live-check', ...input }),
            cwd: repo,
            folder: 'documents',
            commandHint: 'docs',
            // The hook's clock is moved by hand to force full passes, so its deadline would not match real time.
            createBackend: () => backend,
            now: () => clock,
        }).then(async output => {
            if (output !== '') {
                log(`HOOK ${event}: ${output}`);
            }
            const failures = join(new StateStore(join(repo, '.git', 'linear-docs')).dir, 'hook.log');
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
            throw new Error(`Refusing to archive ${id}: the check did not create it`);
        }
        const response = await requestLinearGraphql({
            authorization: await options.authorization(),
            query: 'mutation ($id: String!) { documentDelete(id: $id) { success } }',
            variables: { id },
        });
        if (!response.ok || response.errors.length > 0) {
            throw new Error(`documentDelete answered ${response.status}: ${response.errors.join('; ')}`);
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

/** The backend with every write refused unless it is a create the check makes or an update of a document it made. */
function guarded(backend: LinearDocsBackend, created: Set<string>): LinearDocsBackend {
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
