import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';

import { normalizePath, searchForWorkspaceRoot } from 'vite';
import type { Plugin } from 'vite';

import { assert } from '@nzyme/utils/assert.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { EncodeCache } from './EncodeCache.js';
import { encodeVariants, resolveEncodings } from './encodeVariants.js';
import type { Aspect, EncodedImage, FixedSize, ImgQuality, VariantFormat } from './encodeVariants.js';
import { getSharedCacheDir } from './getSharedCacheDir.js';

/** Options of {@link imgPlugin}. */
export interface ImgPluginOptions {
    /**
     * Where encoded variants are cached, resolved against the Vite root. By default `.cache/nzyme-img` in the main
     * checkout of the root's git clone, shared by every worktree (`getSharedCacheDir`), and
     * `node_modules/.cache/nzyme-img` of the root outside git. Never under `.git/`: Vite's default `server.fs.deny`
     * would refuse to serve it in dev.
     */
    cacheDir?: string;
    /** The encode quality per format, over the defaults (AVIF 50, WebP 75, JPEG 80). */
    quality?: ImgQuality;
}

/** The import query this plugin claims: `img` is always its last parameter. */
const IMG_QUERY_RE = /[?&]img$/;
const DEFAULT_SIZES = '100vw';
const FIXED_SIZE_RE = /^([1-9]\d*)x([1-9]\d*)$/;
const ASPECT_RE = /^([1-9]\d*):([1-9]\d*)$/;

const MIME_TYPES = immutable({
    avif: 'image/avif',
    webp: 'image/webp',
    jpeg: 'image/jpeg',
    png: 'image/png',
} satisfies Record<VariantFormat, string>);

/** The parsed query of an `img` import. */
interface ImgQuery {
    sizes: string | undefined;
    size: FixedSize | undefined;
    aspect: Aspect | undefined;
}

/**
 * Vite plugin turning `photo.jpg?img`, `photo.jpg?sizes=<sizes attribute>&img` and `photo.jpg?size=<W>x<H>&img`
 * imports (each but `size` optionally with `aspect=<W>:<H>`, a centred cover crop) into an `ImageAsset`: AVIF, WebP and a JPEG/PNG fallback at the widths the `sizes` need, plus
 * an inline thumbnail. Variants are encoded into a disk cache and imported from there with `?no-inline`, so
 * Vite's asset pipeline hashes, emits and serves them, and server and client builds share their URLs.
 * Add `@nzyme/vite-img/client` to `types` for the import's type.
 * @__NO_SIDE_EFFECTS__
 */
export function imgPlugin(options: ImgPluginOptions = {}): Plugin {
    let cache: EncodeCache | undefined;
    const encodings = resolveEncodings(options.quality);

    return {
        name: 'nzyme:img',
        enforce: 'pre',
        config(config) {
            const root = resolve(config.root ?? process.cwd());
            const allow = [resolveCacheDir(root)];
            // Vite falls back to the workspace root only while `allow` is unset; setting it here would drop it.
            if (config.server?.fs?.allow === undefined) {
                allow.push(searchForWorkspaceRoot(root));
            }
            return { server: { fs: { allow } } };
        },
        configResolved(config) {
            cache = new EncodeCache({ dir: resolveCacheDir(config.root) });
        },
        async buildStart() {
            try {
                await getCache().sweep();
            } catch (error) {
                this.warn(`Cannot sweep the image cache: ${String(error)}`);
            }
        },
        async resolveId(source, importer) {
            if (!IMG_QUERY_RE.test(source)) {
                return undefined;
            }

            const [path, query] = splitQuery(source);
            const resolved = await this.resolve(path, importer, { skipSelf: true });
            if (!resolved) {
                return undefined;
            }

            return `${resolved.id}?${formatQuery(parseQuery(query, path))}`;
        },
        async load(id) {
            if (!IMG_QUERY_RE.test(id)) {
                return undefined;
            }

            const [path, query] = splitQuery(id);
            const { sizes, size, aspect } = parseQuery(query, path);
            this.addWatchFile(path);

            let source: Buffer;
            try {
                source = await readFile(path);
            } catch (error) {
                return this.error(new Error(`Cannot read image ${path}`, { cause: error }));
            }

            try {
                const image = await encodeVariants({
                    source,
                    name: basename(path, extname(path)).toLowerCase(),
                    sizes,
                    size,
                    aspect,
                    encodings,
                    cache: getCache(),
                });
                return generateModule(image, sizes ?? DEFAULT_SIZES);
            } catch (error) {
                return this.error(
                    new Error(
                        `Cannot encode image ${path}: ${error instanceof Error ? error.message : String(error)}`,
                        {
                            cause: error,
                        },
                    ),
                );
            }
        },
    };

    function resolveCacheDir(root: string): string {
        if (options.cacheDir) {
            return resolve(root, options.cacheDir);
        }
        return getSharedCacheDir(root) ?? resolve(root, 'node_modules/.cache/nzyme-img');
    }

    function getCache(): EncodeCache {
        assert(cache, 'The image cache is created once the config is resolved');
        return cache;
    }
}

function splitQuery(id: string): [path: string, query: string] {
    const index = id.indexOf('?');
    return [id.slice(0, index), id.slice(index + 1)];
}

/**
 * Parses an `img` query. A raw `sizes` keeps its spaces, commas and parentheses; `+` is escaped first so that
 * `calc(50vw + 1rem)` is not read as a space.
 */
function parseQuery(query: string, path: string): ImgQuery {
    const params = new URLSearchParams(query.replaceAll('+', '%2B'));
    let sizes: string | undefined;
    let size: FixedSize | undefined;
    let aspect: Aspect | undefined;

    for (const [key, value] of params) {
        switch (key) {
            // Vite adds `import` to dev requests of a non-JS file, and `t` after a hot update.
            case 'img':
            case 'import':
            case 't':
                break;
            case 'sizes':
                sizes = value;
                break;
            case 'size':
                size = parseFixedSize(value, path);
                break;
            case 'aspect':
                aspect = parseAspect(value, path);
                break;
            default:
                throw new Error(
                    `Unknown query parameter "${key}" in the image import of ${path}: only "sizes", "size" and "aspect" are allowed before "img"`,
                );
        }
    }

    if (sizes !== undefined && size) {
        throw new Error(`The image import of ${path} has both "sizes" and "size": a fixed size takes no sizes`);
    }

    if (aspect && size) {
        throw new Error(`The image import of ${path} has both "aspect" and "size": a fixed size sets its own aspect`);
    }

    return { sizes, size, aspect };
}

function parseFixedSize(value: string, path: string): FixedSize {
    const match = FIXED_SIZE_RE.exec(value);
    if (!match) {
        throw new Error(`Invalid "size=${value}" in the image import of ${path}: expected <width>x<height> in px`);
    }
    return { width: Number(match[1]), height: Number(match[2]) };
}

function parseAspect(value: string, path: string): Aspect {
    const match = ASPECT_RE.exec(value);
    if (!match) {
        throw new Error(`Invalid "aspect=${value}" in the image import of ${path}: expected <width>:<height>`);
    }
    return { width: Number(match[1]), height: Number(match[2]) };
}

/** The canonical query of a resolved id: one module per image and options, whatever Vite added to the request. */
function formatQuery({ sizes, size, aspect }: ImgQuery): string {
    const params = new URLSearchParams();
    if (sizes !== undefined) {
        params.set('sizes', sizes);
    }
    if (size) {
        params.set('size', `${size.width}x${size.height}`);
    }
    if (aspect) {
        params.set('aspect', `${aspect.width}:${aspect.height}`);
    }
    params.append('img', '');
    // `URLSearchParams` writes spaces as `+`, which `parseQuery` reads as a literal plus.
    return params.toString().replaceAll('+', '%20').replace(/img=$/, 'img');
}

/** Generates the module exporting the `ImageAsset`; every variant is an asset import, so Vite owns its URL. */
function generateModule(image: EncodedImage, sizes: string): string {
    const imports: string[] = [];
    const srcsets = new Map<VariantFormat, string[]>();

    for (const variant of image.variants) {
        const name = `v${imports.length}`;
        imports.push(`import ${name} from ${JSON.stringify(`${normalizePath(variant.path)}?no-inline`)};`);
        const srcset = srcsets.get(variant.format) ?? [];
        srcset.push(`${name} + ${JSON.stringify(` ${variant.width}w`)}`);
        srcsets.set(variant.format, srcset);
    }

    const sources: string[] = [];
    for (const format of ['avif', 'webp'] as const) {
        const srcset = srcsets.get(format);
        if (srcset) {
            sources.push(`{ type: ${JSON.stringify(MIME_TYPES[format])}, srcset: ${joinSrcset(srcset)} }`);
        }
    }

    const fallback = image.variants.filter(variant => variant.format === image.fallbackFormat);
    const widest = fallback.at(-1);
    assert(widest, 'An image always has a fallback variant');
    const fallbackSrcset = srcsets.get(image.fallbackFormat);
    assert(fallbackSrcset, 'An image always has a fallback variant');

    return [
        ...imports,
        `export default {`,
        `    width: ${image.width},`,
        `    height: ${image.height},`,
        `    sizes: ${JSON.stringify(sizes)},`,
        `    sources: [${sources.join(', ')}],`,
        `    fallback: { type: ${JSON.stringify(MIME_TYPES[image.fallbackFormat])}, src: v${image.variants.indexOf(widest)}, srcset: ${joinSrcset(fallbackSrcset)} },`,
        `    thumbnail: ${JSON.stringify(image.thumbnail)},`,
        `};`,
    ].join('\n');
}

function joinSrcset(entries: string[]): string {
    return entries.join(' + ", " + ');
}
