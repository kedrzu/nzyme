import { readFile } from 'node:fs/promises';

import sharp from 'sharp';
import type { ResizeOptions, Sharp } from 'sharp';

import { assertNever } from '@nzyme/utils/assertNever.js';
import { immutable } from '@nzyme/utils/immutable.js';

import { createCacheKey } from './EncodeCache.js';
import type { EncodeCache } from './EncodeCache.js';
import { planWidths } from './planWidths.js';

/** A format a variant is encoded to. */
export type VariantFormat = 'avif' | 'webp' | 'jpeg' | 'png';

/** The default settings of each format; part of every cache key, so changing one re-encodes. */
const DEFAULT_ENCODINGS = immutable({
    avif: { quality: 50, effort: 4 },
    webp: { quality: 75 },
    jpeg: { quality: 80, mozjpeg: true },
    png: { compressionLevel: 9 },
});
const THUMBNAIL_WIDTH = 16;
const THUMBNAIL_ENCODING = immutable({ quality: 40 });

/** The encode quality (1–100) per lossy format; a format left out keeps its default. PNG is always lossless. */
export interface ImgQuality {
    /** 50 by default. */
    avif?: number;
    /** 75 by default. */
    webp?: number;
    /** 80 by default. */
    jpeg?: number;
}

/** The sharp settings of every format, as {@link resolveEncodings} returns them. */
export type Encodings = ReturnType<typeof resolveEncodings>;

/**
 * Merges the given qualities over the defaults. Without any, the result equals the defaults key for key, so the
 * cache keys of existing entries stay valid.
 * @__NO_SIDE_EFFECTS__
 */
export function resolveEncodings(quality: ImgQuality = {}) {
    return {
        avif: { ...DEFAULT_ENCODINGS.avif, quality: quality.avif ?? DEFAULT_ENCODINGS.avif.quality },
        webp: { ...DEFAULT_ENCODINGS.webp, quality: quality.webp ?? DEFAULT_ENCODINGS.webp.quality },
        jpeg: { ...DEFAULT_ENCODINGS.jpeg, quality: quality.jpeg ?? DEFAULT_ENCODINGS.jpeg.quality },
        png: DEFAULT_ENCODINGS.png,
    };
}

/** A fixed output size, cover-cropped about the centre. */
export interface FixedSize {
    width: number;
    height: number;
}

/** Params of {@link encodeVariants}. */
export interface EncodeVariantsParams {
    /** The source image's bytes. */
    source: Uint8Array;
    /** The source file name without its extension; the readable part of every variant's file name. */
    name: string;
    /** The `sizes` attribute the widths are planned for; the default ladder when undefined. */
    sizes: string | undefined;
    /** One variant of exactly this size instead of a ladder of widths. */
    size: FixedSize | undefined;
    /** The settings of each format, from {@link resolveEncodings}. */
    encodings: Encodings;
    cache: EncodeCache;
}

/** One encoded variant file. */
export interface EncodedVariant {
    format: VariantFormat;
    width: number;
    /** Absolute path of the file in the cache. */
    path: string;
}

/** Everything {@link encodeVariants} produced for one image. */
export interface EncodedImage {
    /** Intrinsic size after EXIF orientation, or the fixed size. */
    width: number;
    height: number;
    /** AVIF and WebP (empty for a fixed size), then the fallback format, each ascending by width. */
    variants: EncodedVariant[];
    /** JPEG, or PNG when the source has visible transparency. */
    fallbackFormat: 'jpeg' | 'png';
    /** A `data:image/webp;base64,…` preview about 16 px wide. */
    thumbnail: string;
}

/**
 * Encodes every variant of an image through the cache: the widths `planWidths` asks for in AVIF, WebP and the
 * fallback format, or a single fallback variant of a fixed size, plus a tiny WebP thumbnail.
 *
 * @throws Error when a fixed size is larger than the source in either dimension.
 */
export async function encodeVariants(params: EncodeVariantsParams): Promise<EncodedImage> {
    const { source, name, sizes, size, encodings, cache } = params;
    const metadata = await sharp(source).metadata();
    const { width: sourceWidth, height: sourceHeight } = metadata.autoOrient;
    const fallbackFormat = metadata.hasAlpha && !(await sharp(source).stats()).isOpaque ? 'png' : 'jpeg';
    const sharpVersion = JSON.stringify(sharp.versions);

    if (size && (size.width > sourceWidth || size.height > sourceHeight)) {
        throw new Error(
            `Fixed size ${size.width}x${size.height} is larger than the ${sourceWidth}x${sourceHeight} source`,
        );
    }

    const width = size?.width ?? sourceWidth;
    const height = size?.height ?? sourceHeight;
    const widths = size ? [size.width] : planWidths(sizes, sourceWidth);
    const formats: VariantFormat[] = size ? [fallbackFormat] : ['avif', 'webp', fallbackFormat];

    const variants = await Promise.all(
        formats.flatMap(format => widths.map(variantWidth => encodeVariant(format, variantWidth))),
    );

    const thumbnailWidth = Math.min(THUMBNAIL_WIDTH, width);
    const thumbnailResize: ResizeOptions = size
        ? { width: thumbnailWidth, height: Math.max(1, Math.round((thumbnailWidth * height) / width)), fit: 'cover' }
        : { width: thumbnailWidth };
    const thumbnailOptions = { thumbnail: thumbnailResize, encoding: THUMBNAIL_ENCODING };
    const thumbnailPath = await cache.getOrCreate(
        createCacheKey({ source, options: thumbnailOptions, sharpVersion }),
        { name: `${name}-thumbnail`, extension: 'webp' },
        () => sharp(source).rotate().resize(thumbnailResize).webp(THUMBNAIL_ENCODING).toBuffer(),
    );
    const thumbnail = `data:image/webp;base64,${(await readFile(thumbnailPath)).toString('base64')}`;

    return { width, height, variants, fallbackFormat, thumbnail };

    async function encodeVariant(format: VariantFormat, variantWidth: number): Promise<EncodedVariant> {
        const resize: ResizeOptions = size
            ? { width: size.width, height: size.height, fit: 'cover', position: 'centre' }
            : { width: variantWidth, withoutEnlargement: true };
        const options = { format, resize, encoding: encodings[format] };
        const key = createCacheKey({ source, options, sharpVersion });
        const path = await cache.getOrCreate(
            key,
            { name: `${name}-${variantWidth}`, extension: extension(format) },
            () => encode(sharp(source).rotate().resize(resize), format, encodings),
        );
        return { format, width: variantWidth, path };
    }
}

function encode(image: Sharp, format: VariantFormat, encodings: Encodings): Promise<Buffer> {
    switch (format) {
        case 'avif':
            return image.avif(encodings.avif).toBuffer();
        case 'webp':
            return image.webp(encodings.webp).toBuffer();
        case 'jpeg':
            return image.jpeg(encodings.jpeg).toBuffer();
        case 'png':
            return image.png(encodings.png).toBuffer();
        default:
            return assertNever(format);
    }
}

function extension(format: VariantFormat): string {
    return format === 'jpeg' ? 'jpg' : format;
}
