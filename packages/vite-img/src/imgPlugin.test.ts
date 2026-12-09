import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import sharp from 'sharp';
import { build, createServer, resolveConfig, searchForWorkspaceRoot } from 'vite';

import type { ImgQuality } from './encodeVariants.js';
import type { ImageAsset } from './ImageAsset.js';
import { imgPlugin } from './imgPlugin.js';
import { planWidths } from './planWidths.js';

const fixtures = join(import.meta.dir, 'fixtures');
const SIZES = '(min-width: 1024px) 50vw, 100vw';
const ENTRY = `
import photo from './photo.jpg?sizes=${SIZES}&img';
import alpha from './alpha.png?img';
import opaque from './opaque.png?img';
import cover from './photo.jpg?size=300x100&img';
import square from './photo.jpg?sizes=200px&aspect=1:1&img';
export { photo, alpha, opaque, cover, square };
`;
const BUILD_TIMEOUT = 120_000;

interface Images {
    photo: ImageAsset;
    alpha: ImageAsset;
    opaque: ImageAsset;
    cover: ImageAsset;
    square: ImageAsset;
}

const IMAGE_NAMES = ['photo', 'alpha', 'opaque', 'cover', 'square'] as const;
const SOURCES = {
    photo: 'photo.jpg',
    alpha: 'alpha.png',
    opaque: 'opaque.png',
    cover: 'photo.jpg',
    square: 'photo.jpg',
} as const;

interface SrcsetEntry {
    url: string;
    width: number;
}

let root: string;
let cacheDir: string;
let client: Images;
let server: Images;

beforeAll(async () => {
    root = await createProject();
    // Outside the root, so the dev server serves it only through the `server.fs.allow` the plugin adds.
    cacheDir = await realpath(await mkdtemp(join(tmpdir(), 'nzyme-img-cache-')));
    client = await buildProject({ cacheDir, outDir: 'client' });
    server = await buildProject({ cacheDir, outDir: 'server', ssr: true });
}, BUILD_TIMEOUT);

afterAll(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(cacheDir, { recursive: true, force: true });
});

describe('imgPlugin build', () => {
    test('server-rendered and client builds reference identical URLs', () => {
        expect(server).toEqual(client);
        expect(client.photo.fallback.src).toStartWith('/assets/photo-800.');
    });

    test('every variant is an emitted file in its declared format, as wide as its descriptor and never wider than the source', async () => {
        for (const name of IMAGE_NAMES) {
            const image = client[name];
            const source = await sharp(join(fixtures, SOURCES[name])).metadata();
            const sets = [...image.sources, image.fallback];
            for (const { type, srcset } of sets) {
                for (const { url, width } of parseSrcset(srcset)) {
                    expect(url).toStartWith('/assets/');
                    const metadata = await sharp(await readFile(join(root, 'dist/client', url))).metadata();
                    expect(`image/${metadata.format === 'heif' ? 'avif' : metadata.format}`).toBe(type);
                    expect(metadata.width).toBe(width);
                    expect(width).toBeLessThanOrEqual(source.width);
                }
            }
        }
    });

    test('the widths follow the sizes of the import, AVIF and WebP first', () => {
        const widths = planWidths(SIZES, 800);
        expect(client.photo.sources.map(source => source.type)).toEqual(['image/avif', 'image/webp']);
        for (const { srcset } of [...client.photo.sources, client.photo.fallback]) {
            expect(parseSrcset(srcset).map(entry => entry.width)).toEqual(widths);
        }
        expect(client.photo.fallback.src).toBe(parseSrcset(client.photo.fallback.srcset).at(-1)?.url ?? '');
        expect(client.photo).toMatchObject({ width: 800, height: 600, sizes: SIZES });
        expect(client.alpha.sizes).toBe('100vw');
    });

    test('variants below the inline limit are still files, never data URIs', async () => {
        const urls = [...client.alpha.sources, client.alpha.fallback].flatMap(set => parseSrcset(set.srcset));
        const sizes = await Promise.all(urls.map(async ({ url }) => (await stat(join(root, 'dist/client', url))).size));
        expect(Math.min(...sizes)).toBeLessThan(4096);
    });

    test('the thumbnail is an inline WebP about 16 px wide and under 1 KB', async () => {
        for (const image of IMAGE_NAMES.map(name => client[name])) {
            expect(image.thumbnail).toStartWith('data:image/webp;base64,');
            expect(image.thumbnail.length).toBeLessThan(1024);
            const bytes = Buffer.from(image.thumbnail.slice('data:image/webp;base64,'.length), 'base64');
            const metadata = await sharp(bytes).metadata();
            expect(metadata).toMatchObject({ format: 'webp', width: 16 });
        }
    });

    test('a fixed size yields exactly that size, one fallback variant cropped to cover', async () => {
        const { cover } = client;
        expect(cover).toMatchObject({ width: 300, height: 100, sources: [] });
        const variants = parseSrcset(cover.fallback.srcset);
        expect(variants).toHaveLength(1);
        const metadata = await sharp(await readFile(join(root, 'dist/client', cover.fallback.src))).metadata();
        expect(metadata).toMatchObject({ format: 'jpeg', width: 300, height: 100 });
        expect(variants).toEqual([{ url: cover.fallback.src, width: 300 }]);
    });

    test('the fallback is JPEG for an opaque source and PNG for a transparent one', () => {
        expect(client.photo.fallback.type).toBe('image/jpeg');
        expect(client.opaque.fallback.type).toBe('image/jpeg');
        expect(client.alpha.fallback.type).toBe('image/png');
    });

    test(
        'a rebuild reuses every cached variant without encoding it again',
        async () => {
            const before = await listCache(cacheDir);
            const rebuilt = await buildProject({ cacheDir, outDir: 'rebuilt' });

            expect(rebuilt).toEqual(client);
            // A re-encode writes a temp file and renames it over the entry, giving it a new inode.
            expect(await listCache(cacheDir)).toEqual(before);
        },
        BUILD_TIMEOUT,
    );

    test(
        'a cold build from another cache produces identical assets',
        async () => {
            const otherCache = await mkdtemp(join(tmpdir(), 'nzyme-img-cache-'));
            try {
                const rebuilt = await buildProject({ cacheDir: otherCache, outDir: 'cold' });
                expect(rebuilt).toEqual(client);
            } finally {
                await rm(otherCache, { recursive: true, force: true });
            }
        },
        BUILD_TIMEOUT,
    );

    test(
        'a quality option re-encodes only the formats it names',
        async () => {
            const rebuilt = await buildProject({ cacheDir, outDir: 'quality', quality: { avif: 30 } });

            const [avif, webp] = rebuilt.photo.sources;
            expect(avif?.srcset).not.toBe(client.photo.sources[0]?.srcset);
            expect(webp?.srcset).toBe(client.photo.sources[1]?.srcset);
            expect(rebuilt.photo.fallback).toEqual(client.photo.fallback);
            const smaller = await readFile(join(root, 'dist/quality', parseSrcset(avif?.srcset ?? '')[0]?.url ?? ''));
            const original = await readFile(
                join(root, 'dist/client', parseSrcset(client.photo.sources[0]?.srcset ?? '')[0]?.url ?? ''),
            );
            expect(smaller.length).toBeLessThan(original.length);
        },
        BUILD_TIMEOUT,
    );

    test('an aspect crops the source about the centre before every variant and the thumbnail', async () => {
        const { square } = client;
        expect([square.width, square.height]).toEqual([600, 600]);
        for (const { srcset } of [...square.sources, square.fallback]) {
            for (const { url, width } of parseSrcset(srcset)) {
                const metadata = await sharp(await readFile(join(root, 'dist/client', url))).metadata();
                expect([metadata.width, metadata.height]).toEqual([width, width]);
            }
        }
        const thumbnail = await sharp(Buffer.from(square.thumbnail.split(',')[1] ?? '', 'base64')).metadata();
        expect(thumbnail.width).toBe(thumbnail.height);
    });

    test.each([
        ['photo.jpg?width=100&img', 'Unknown query parameter "width"'],
        ['photo.jpg?size=100&img', 'Invalid "size=100"'],
        ['photo.jpg?size=100x100&sizes=50vw&img', 'has both "sizes" and "size"'],
        ['photo.jpg?size=1600x100&img', 'Fixed size 1600x100 is larger than the 800x600 source'],
        ['photo.jpg?aspect=4x5&img', 'Invalid "aspect=4x5"'],
        ['photo.jpg?size=100x100&aspect=1:1&img', 'has both "aspect" and "size"'],
    ])('rejects %s', async (specifier, message) => {
        await writeFile(join(root, 'invalid.js'), `export { default } from './${specifier}';`);

        await expect(
            build({
                root,
                configFile: false,
                logLevel: 'silent',
                plugins: [imgPlugin({ cacheDir })],
                build: { write: false, rollupOptions: { input: join(root, 'invalid.js') } },
            }),
        ).rejects.toThrow(message);
    });
});

describe('imgPlugin config', () => {
    test('allows the cache directory and keeps the workspace root when the config allows nothing', async () => {
        const config = await resolveConfig({ root, configFile: false, plugins: [imgPlugin({ cacheDir })] }, 'serve');

        expect(config.server.fs.allow).toContain(cacheDir);
        expect(config.server.fs.allow).toContain(searchForWorkspaceRoot(root));
    });

    test('adds the cache directory to an explicit allow list', async () => {
        const config = await resolveConfig(
            { root, configFile: false, plugins: [imgPlugin({ cacheDir })], server: { fs: { allow: [fixtures] } } },
            'serve',
        );

        expect(config.server.fs.allow).toContain(fixtures);
        expect(config.server.fs.allow).toContain(cacheDir);
        expect(config.server.fs.allow).not.toContain(searchForWorkspaceRoot(root));
    });

    test('caches in the main checkout of the git clone by default, from a worktree too', async () => {
        const repos = await realpath(await mkdtemp(join(tmpdir(), 'nzyme-img-git-')));
        try {
            const main = join(repos, 'main');
            const worktree = join(repos, 'worktree');
            git(repos, 'init', '--quiet', main);
            git(
                main,
                '-c',
                'user.name=test',
                '-c',
                'user.email=test@test',
                'commit',
                '--quiet',
                '--allow-empty',
                '-m',
                'init',
            );
            git(main, 'worktree', 'add', '--quiet', '--detach', worktree);

            const config = await resolveConfig({ root: worktree, configFile: false, plugins: [imgPlugin()] }, 'serve');

            expect(config.server.fs.allow).toContain(join(main, '.cache/nzyme-img'));
        } finally {
            await rm(repos, { recursive: true, force: true });
        }
    });

    test('caches under node_modules/.cache/nzyme-img of the root outside git', async () => {
        const config = await resolveConfig({ root, configFile: false, plugins: [imgPlugin()] }, 'serve');

        expect(config.server.fs.allow).toContain(join(root, 'node_modules/.cache/nzyme-img'));
    });
});

describe('imgPlugin dev server', () => {
    test(
        'serves every variant, cached or freshly imported, and the client import of a raw sizes query',
        async () => {
            const dev = await createServer({
                root,
                configFile: false,
                logLevel: 'silent',
                plugins: [imgPlugin({ cacheDir })],
                server: { host: '127.0.0.1', port: 0, ws: false },
            });
            try {
                await dev.listen();
                const address = dev.httpServer?.address() as AddressInfo;
                const origin = `http://127.0.0.1:${address.port}`;

                // Before any module imported it (a page reloaded after a restart), only `server.fs.allow` admits it.
                const cached = (await readdir(cacheDir, { recursive: true })).find(file => file.endsWith('.avif'));
                expect(cached).toBeDefined();
                expect((await fetch(`${origin}/@fs${join(cacheDir, cached ?? '')}`)).status).toBe(200);

                const images = (await dev.ssrLoadModule('/main.js')) as Images;
                expect(images.photo.sizes).toBe(SIZES);
                for (const image of IMAGE_NAMES.map(name => images[name])) {
                    for (const { type, srcset } of [...image.sources, image.fallback]) {
                        for (const { url } of parseSrcset(srcset)) {
                            expect(url).toStartWith('/@fs/');
                            const response = await fetch(origin + url);
                            expect(response.status).toBe(200);
                            expect(response.headers.get('content-type')).toBe(type);
                        }
                    }
                }

                const entry = await (await fetch(`${origin}/main.js`)).text();
                const photoUrl = /from "(\/photo\.jpg\?[^"]*sizes=[^"]*&img)"/.exec(entry)?.[1];
                expect(photoUrl).toBeDefined();
                const photo = await fetch(origin + photoUrl);
                expect(photo.status).toBe(200);
                expect(await photo.text()).toContain(JSON.stringify(SIZES));
            } finally {
                await dev.close();
            }
        },
        BUILD_TIMEOUT,
    );
});

describe('imgPlugin in Vitest', () => {
    test(
        'a raw sizes query loads in a Vitest test',
        async () => {
            const { startVitest } = await import('vitest/node');
            await writeFile(
                join(root, 'img.test.js'),
                `import photo from './photo.jpg?sizes=${SIZES}&img';
test('loads', () => {
    expect(photo.sizes).toBe(${JSON.stringify(SIZES)});
    expect(photo.sources).toHaveLength(2);
});
`,
            );

            const vitest = await startVitest(
                'test',
                ['img.test.js'],
                { root, config: false, watch: false, globals: true, reporters: [] },
                { plugins: [imgPlugin({ cacheDir })], logLevel: 'silent' },
            );
            try {
                const files = vitest.state.getFiles();
                expect(files.map(file => file.result?.state)).toEqual(['pass']);
            } finally {
                await vitest.close();
            }
        },
        BUILD_TIMEOUT,
    );
});

async function createProject(): Promise<string> {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'nzyme-img-project-')));
    await cp(fixtures, dir, { recursive: true });
    await writeFile(join(dir, 'main.js'), ENTRY);
    return dir;
}

interface BuildProjectParams {
    cacheDir: string;
    outDir: string;
    ssr?: boolean;
    quality?: ImgQuality;
}

/** Builds `main.js` and imports the result; each build needs its own `outDir`, as imports are cached by path. */
async function buildProject({
    cacheDir: projectCacheDir,
    outDir,
    ssr = false,
    quality,
}: BuildProjectParams): Promise<Images> {
    const out = join(root, 'dist', outDir);
    await build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [imgPlugin({ cacheDir: projectCacheDir, quality })],
        build: {
            outDir: out,
            emptyOutDir: true,
            minify: false,
            modulePreload: false,
            ssr: ssr ? join(root, 'main.js') : undefined,
            rollupOptions: {
                input: join(root, 'main.js'),
                preserveEntrySignatures: 'strict',
                output: { entryFileNames: 'main.js' },
            },
        },
    });
    return (await import(join(out, 'main.js'))) as Images;
}

function parseSrcset(srcset: string): SrcsetEntry[] {
    return srcset.split(', ').map(entry => {
        const [url = '', descriptor = ''] = entry.split(' ');
        return { url, width: Number(descriptor.slice(0, -1)) };
    });
}

/** Every cache entry with its inode, which only a re-encode changes. */
async function listCache(dir: string): Promise<string[]> {
    const entries: string[] = [];
    for (const file of await readdir(dir, { recursive: true })) {
        const info = await stat(join(dir, file));
        if (info.isFile()) {
            entries.push(`${file}:${info.ino}`);
        }
    }
    return entries.toSorted();
}

function git(cwd: string, ...args: string[]) {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
}
