import { readdir, readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';

import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { lookup as mimeLookup } from 'mime-types';
import { stringifyQuery } from 'ufo';

import { ApplicationError } from '@nzyme/logging/ApplicationError.js';
import type { Logger } from '@nzyme/logging/Logger.js';
import { forEachParalell } from '@nzyme/utils/array/forEachParalell.js';
import { splitIntoChunks } from '@nzyme/utils/array/splitIntoChunks.js';
import { assertValue } from '@nzyme/utils/assert.js';

import { throwIfS3DeleteErrors } from './throwIfS3DeleteErrors.js';

/**
 * Options for uploading files to an S3 bucket.
 *
 * A file is synced when it passes {@link include} (if set) and does not match {@link exclude} (if set).
 *
 * Two kinds of key reach the callbacks. `include` and `exclude` get the file's POSIX path relative to
 * {@link sourcePath}. `rename`, `cacheControl`, `contentType` and `tags` get the full object key:
 * the destination prefix joined with that relative path, and for all but `rename` already renamed.
 */
export interface UploadFilesOptions {
    /**
     * The cache control header to set for the files.
     */
    cacheControl?: ((key: string) => string) | string;
    /**
     * Whether to delete the objects under the destination prefix that have no local file. An object
     * the filters leave out (one failing {@link include} or matching {@link exclude}) is never deleted:
     * on this side they get the object's key relative to the prefix, which is the renamed path when
     * {@link rename} is set.
     */
    deleteMissing?: boolean;
    /**
     * The destination, as `s3://bucket/prefix`. The prefix may be empty.
     */
    destinationPath: string;
    /**
     * A filter for the files to skip: a file it matches is not synced, even when {@link include} matches it.
     */
    exclude?: Filter | RegExp;
    /**
     * A filter for the files to sync: when set, a file it does not match is not synced. {@link exclude}
     * still applies to the files it matches.
     */
    include?: Filter | RegExp;
    /**
     * A logger to use for logging.
     */
    logger?: Logger;
    /**
     * AWS region of the destination bucket. Required when the bucket does not live in the ambient
     * `AWS_REGION` — e.g. global/edge app buckets pinned to `us-east-1`. Without it the SDK uses the
     * ambient region and S3 answers cross-region requests with `PermanentRedirect`. Ignored when
     * {@link s3Client} is supplied.
     */
    region?: string;
    /**
     * A function to rename the files.
     */
    rename?: (key: string) => string;
    /**
     * Optional S3 client to use, left open afterwards. Defaults to a new client for {@link region},
     * destroyed when the sync ends.
     */
    s3Client?: S3Client;
    /**
     * A function to set the content type for the files.
     * Should return `null` or `undefined` to fall back to the default content type.
     */
    contentType?: (key: string) => string | null | undefined;
    /**
     * The path to the source files.
     */
    sourcePath: string;
    /**
     * The tags to set for the files.
     */
    tags?: ((key: string) => Record<string, string>) | Record<string, string>;
}

type Filter = (key: string) => boolean;

interface LocalFile {
    filePath: string;
    relativePath: string;
    size: number;
    mtimeMs: number;
}

interface BucketObject {
    size: number;
    lastModifiedMs: number;
}

const MAX_CONCURRENT_UPLOADS = 10;
/** The most keys one `DeleteObjects` request accepts. */
const DELETE_BATCH_SIZE = 1000;

/**
 * Syncs a local directory to a bucket prefix: uploads the files missing from the bucket or differing
 * from it (by size, or by a local modification time newer than the object), and with
 * {@link UploadFilesOptions.deleteMissing} deletes the objects with no local file. Deleting runs only
 * after every upload succeeded, and an object uploaded by a failed run is newer than its file, so a
 * re-run picks up only what is still missing.
 */
export async function uploadFilesToS3Bucket(options: UploadFilesOptions) {
    const { sourcePath, destinationPath, logger } = options;
    const { bucket, prefix } = parseS3Destination(destinationPath);
    const isSynced = createSyncFilter(options);
    const s3Client = options.s3Client ?? new S3Client({ region: options.region });

    try {
        logger?.info('Uploading files to S3', { sourcePath, destinationPath });

        const [localFiles, bucketObjects] = await Promise.all([
            listLocalFiles(sourcePath),
            listBucketObjects(s3Client, bucket, prefix),
        ]);

        // Keyed by the final key: two files renamed to one key leave the last one, as S3 would.
        const localFilesByKey = new Map<string, LocalFile>();
        for (const file of localFiles) {
            const key = joinKey(prefix, file.relativePath);
            localFilesByKey.set(options.rename ? options.rename(key) : key, file);
        }

        const created: string[] = [];
        const updated: string[] = [];
        for (const [key, file] of localFilesByKey) {
            if (!isSynced(file.relativePath)) {
                continue;
            }

            const bucketObject = bucketObjects.get(key);
            if (!bucketObject) {
                created.push(key);
            } else if (
                bucketObject.size !== file.size ||
                // S3 keeps `LastModified` to the second; a file written in the second of its last upload is not newer.
                Math.floor(file.mtimeMs / 1000) * 1000 > bucketObject.lastModifiedMs
            ) {
                updated.push(key);
            }
        }

        await forEachParalell([...created, ...updated], {
            concurrency: MAX_CONCURRENT_UPLOADS,
            callback: key => uploadFile(key, assertValue(localFilesByKey.get(key))),
        });

        const deleted = options.deleteMissing
            ? [...bucketObjects.keys()].filter(
                  key => !localFilesByKey.has(key) && isSynced(key.slice(prefix ? prefix.length + 1 : 0)),
              )
            : [];

        for (const keys of splitIntoChunks(deleted, DELETE_BATCH_SIZE)) {
            const response = await s3Client.send(
                new DeleteObjectsCommand({
                    Bucket: bucket,
                    Delete: { Objects: keys.map(key => ({ Key: key })) },
                }),
            );
            throwIfS3DeleteErrors(bucket, response.Errors);
        }

        logger?.info('Finished uploading files to S3', {
            sourcePath,
            destinationPath,
            created: created.length,
            updated: updated.length,
            deleted: deleted.length,
        });
    } finally {
        if (!options.s3Client) {
            s3Client.destroy();
        }
    }

    async function uploadFile(key: string, file: LocalFile) {
        const tags = typeof options.tags === 'function' ? options.tags(key) : options.tags;
        const cacheControl =
            typeof options.cacheControl === 'function' ? options.cacheControl(key) : options.cacheControl;

        await s3Client.send(
            new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                // A buffer rather than a stream, so the SDK can retry the request.
                Body: await readFile(file.filePath),
                ContentType: getContentType(options, key),
                CacheControl: cacheControl,
                Tagging: tags ? stringifyQuery(tags) : undefined,
            }),
        );
    }
}

/** Splits `s3://bucket/prefix` into the bucket and the prefix, without leading or trailing slashes. */
function parseS3Destination(destinationPath: string) {
    const match = /^s3:\/\/([^/]+)\/*(.*?)\/*$/.exec(destinationPath);
    if (!match) {
        throw new ApplicationError('Destination must be an s3://bucket/prefix URL', { destinationPath });
    }

    return { bucket: assertValue(match[1]), prefix: match[2] ?? '' };
}

function joinKey(prefix: string, relativePath: string) {
    return prefix ? `${prefix}/${relativePath}` : relativePath;
}

/** Synced means `include` matches (or is not set) and `exclude` does not. */
function createSyncFilter(options: UploadFilesOptions): Filter {
    const include = toFilter(options.include);
    const exclude = toFilter(options.exclude);

    return relativePath => (include?.(relativePath) ?? true) && !exclude?.(relativePath);
}

function toFilter(filter: Filter | RegExp | undefined): Filter | undefined {
    if (filter instanceof RegExp) {
        return key => filter.test(key);
    }

    return filter;
}

/** Lists the files under `directory`, recursively, following symlinks. Paths are relative and POSIX. */
async function listLocalFiles(directory: string): Promise<LocalFile[]> {
    const files: LocalFile[] = [];

    for (const entry of await readdir(directory, { recursive: true })) {
        const filePath = path.join(directory, entry);
        const stats = await stat(filePath);

        if (stats.isFile()) {
            files.push({
                filePath,
                relativePath: entry.split(path.sep).join('/'),
                size: stats.size,
                mtimeMs: stats.mtimeMs,
            });
        }
    }

    return files;
}

/** Lists the objects under `prefix/` (the whole bucket for an empty prefix), keyed by their key. */
async function listBucketObjects(s3Client: S3Client, bucket: string, prefix: string) {
    const objects = new Map<string, BucketObject>();
    let continuationToken: string | undefined;

    do {
        const response = await s3Client.send(
            new ListObjectsV2Command({
                Bucket: bucket,
                Prefix: prefix ? `${prefix}/` : undefined,
                ContinuationToken: continuationToken,
            }),
        );

        for (const object of response.Contents ?? []) {
            const key = assertValue(object.Key);
            // A key ending in `/` is a folder placeholder, never a file of ours.
            if (!key.endsWith('/')) {
                objects.set(key, {
                    size: assertValue(object.Size),
                    lastModifiedMs: assertValue(object.LastModified).getTime(),
                });
            }
        }

        continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);

    return objects;
}

function getContentType(options: UploadFilesOptions, key: string): string {
    if (options.contentType) {
        const contentType = options.contentType(key);
        if (contentType) {
            return contentType;
        }
    }

    return mimeLookup(key) || 'text/html';
}
