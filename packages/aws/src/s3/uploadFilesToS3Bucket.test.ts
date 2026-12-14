import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { S3Client } from '@aws-sdk/client-s3';
import { afterAll, expect, test } from 'bun:test';

import type { UploadFilesOptions } from './uploadFilesToS3Bucket.js';
import { uploadFilesToS3Bucket } from './uploadFilesToS3Bucket.js';

interface Call {
    command: string;
    input: Record<string, unknown>;
}

interface FakeObject {
    size: number;
    lastModifiedMs: number;
}

const BUCKET = 'bucket';
const HOUR_MS = 60 * 60 * 1000;
const sourceDirectories: string[] = [];

afterAll(async () => {
    for (const directory of sourceDirectories) {
        await rm(directory, { recursive: true, force: true });
    }
});

/**
 * An S3Client answered in-process at the top of its middleware stack: no request is ever made. The
 * bucket is `objects`, which the fake updates on PutObject and DeleteObjects.
 */
function fakeS3(initialObjects: Record<string, FakeObject> = {}, pageSize = 1000) {
    const calls: Call[] = [];
    const objects = new Map(Object.entries(initialObjects));
    const client = new S3Client({ region: 'eu-west-1' });
    client.middlewareStack.add(
        (_next, context) => args => {
            const input: Record<string, unknown> = { ...args.input };
            const command = context.commandName ?? '';
            calls.push({ command, input });
            return Promise.resolve({ output: { $metadata: {}, ...respond(command, input) }, response: {} });
        },
        { step: 'initialize', name: 'fakeS3' },
    );
    return { client, calls, objects, puts, deletes };

    function respond(command: string, input: Record<string, unknown>) {
        if (command === 'ListObjectsV2Command') {
            const prefix = typeof input['Prefix'] === 'string' ? input['Prefix'] : '';
            const offset = Number(input['ContinuationToken'] ?? 0);
            const keys = [...objects.keys()].filter(key => key.startsWith(prefix)).toSorted();
            const page = keys.slice(offset, offset + pageSize);
            const isTruncated = offset + pageSize < keys.length;
            return {
                Contents: page.map(key => {
                    const object = objects.get(key);
                    return { Key: key, Size: object?.size, LastModified: new Date(object?.lastModifiedMs ?? 0) };
                }),
                IsTruncated: isTruncated,
                NextContinuationToken: isTruncated ? String(offset + pageSize) : undefined,
            };
        }

        if (command === 'PutObjectCommand') {
            const body = input['Body'];
            // Like the service, LastModified is kept to the second.
            objects.set(String(input['Key']), {
                size: body instanceof Uint8Array ? body.length : 0,
                lastModifiedMs: Math.floor(Date.now() / 1000) * 1000,
            });
            return {};
        }

        if (command === 'DeleteObjectsCommand') {
            const keys = deletedKeys(input);
            for (const key of keys) {
                objects.delete(key);
            }
            return { Deleted: keys.map(key => ({ Key: key })) };
        }

        return {};
    }

    function puts() {
        return calls.filter(call => call.command === 'PutObjectCommand');
    }

    function deletes() {
        return calls.filter(call => call.command === 'DeleteObjectsCommand');
    }
}

function deletedKeys(input: Record<string, unknown>): string[] {
    const del = input['Delete'];
    const list = typeof del === 'object' && del != null && 'Objects' in del ? del.Objects : [];
    return (Array.isArray(list) ? (list as unknown[]) : []).flatMap(item =>
        typeof item === 'object' && item != null && 'Key' in item && typeof item.Key === 'string' ? [item.Key] : [],
    );
}

/** A bucket object newer than every source file, of the given size. */
function existing(size: number): FakeObject {
    return { size, lastModifiedMs: Date.now() };
}

/** Writes the files into a fresh directory, dated an hour back so the bucket's copies are newer. */
async function createSource(files: Record<string, string>) {
    const directory = await mkdtemp(path.join(tmpdir(), 'upload-files-'));
    sourceDirectories.push(directory);

    for (const [relativePath, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(directory, relativePath)), { recursive: true });
        await writeFile(path.join(directory, relativePath), content);
        await setModified(directory, relativePath, Date.now() - HOUR_MS);
    }

    return directory;
}

async function setModified(directory: string, relativePath: string, timeMs: number) {
    const time = new Date(timeMs);
    await utimes(path.join(directory, relativePath), time, time);
}

function sync(s3Client: S3Client, options: Omit<UploadFilesOptions, 's3Client'>) {
    return uploadFilesToS3Bucket({ ...options, s3Client });
}

test('uploads the missing files under the prefix, with the renamed key and its metadata', async () => {
    const source = await createSource({ 'index.html': '<html/>', 'Docs/Guide.TXT': 'guide', 'data.bin': 'x' });
    const s3 = fakeS3();
    const renamed: string[] = [];

    await sync(s3.client, {
        sourcePath: source,
        destinationPath: `s3://${BUCKET}/app/static/`,
        rename: key => {
            renamed.push(key);
            return key.toLowerCase();
        },
        cacheControl: key => (key === 'app/static/index.html' ? 'no-cache' : 'max-age=60'),
        contentType: key => (key.endsWith('.bin') ? 'application/x-test' : null),
        tags: key => ({ type: 'app', html: String(key.endsWith('.html')) }),
    });

    expect(renamed.toSorted()).toEqual(['app/static/Docs/Guide.TXT', 'app/static/data.bin', 'app/static/index.html']);
    expect(s3.calls[0]?.input).toMatchObject({ Bucket: BUCKET, Prefix: 'app/static/' });
    const puts = s3
        .puts()
        .map(({ input }): Record<string, unknown> => ({ ...input, Body: String(input['Body']) }))
        .toSorted((a, b) => String(a['Key']).localeCompare(String(b['Key'])));
    expect(puts).toEqual([
        {
            Bucket: BUCKET,
            Key: 'app/static/data.bin',
            Body: 'x',
            ContentType: 'application/x-test',
            CacheControl: 'max-age=60',
            Tagging: 'type=app&html=false',
        },
        {
            Bucket: BUCKET,
            Key: 'app/static/docs/guide.txt',
            Body: 'guide',
            ContentType: 'text/plain',
            CacheControl: 'max-age=60',
            Tagging: 'type=app&html=false',
        },
        {
            Bucket: BUCKET,
            Key: 'app/static/index.html',
            Body: '<html/>',
            ContentType: 'text/html',
            CacheControl: 'no-cache',
            Tagging: 'type=app&html=true',
        },
    ]);
});

test('an empty prefix syncs to the bucket root', async () => {
    const source = await createSource({ 'a.txt': 'a' });
    const s3 = fakeS3();

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}` });

    expect(s3.calls[0]?.input['Prefix']).toBeUndefined();
    expect([...s3.objects.keys()]).toEqual(['a.txt']);
});

test('skips the files the bucket already has and updates the ones changed in size or modified later', async () => {
    const source = await createSource({ 'same.txt': 'same', 'resized.txt': 'much longer', 'touched.txt': 'xyz' });
    await setModified(source, 'touched.txt', Date.now() + HOUR_MS);
    const s3 = fakeS3({
        'p/same.txt': existing(4),
        'p/resized.txt': existing(5),
        'p/touched.txt': existing(3),
    });

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p` });

    expect(
        s3
            .puts()
            .map(call => call.input['Key'])
            .toSorted(),
    ).toEqual(['p/resized.txt', 'p/touched.txt']);
});

test('a file modified in the same second as its object is not newer', async () => {
    const source = await createSource({ 'a.txt': 'a' });
    const uploadedMs = Math.floor(Date.now() / 1000) * 1000;
    await setModified(source, 'a.txt', uploadedMs + 500);
    const s3 = fakeS3({ 'p/a.txt': { size: 1, lastModifiedMs: uploadedMs } });

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p` });

    expect(s3.puts()).toEqual([]);
});

test('a second run after a full sync uploads nothing', async () => {
    const source = await createSource({ 'a.txt': 'a', 'b/c.txt': 'c' });
    const s3 = fakeS3();
    const options = { sourcePath: source, destinationPath: `s3://${BUCKET}/p`, deleteMissing: true };

    await sync(s3.client, options);
    s3.calls.length = 0;
    await sync(s3.client, options);

    expect(s3.calls.map(call => call.command)).toEqual(['ListObjectsV2Command']);
});

test('reads every page of the listing', async () => {
    const files = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, 'v']));
    const source = await createSource(files);
    const s3 = fakeS3(Object.fromEntries(Object.keys(files).map(file => [`p/${file}`, existing(1)])), 2);

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p` });

    expect(s3.calls.filter(call => call.command === 'ListObjectsV2Command')).toHaveLength(3);
    expect(s3.puts()).toEqual([]);
});

test('deleteMissing deletes the objects with no local file, matched by the renamed key', async () => {
    const source = await createSource({ 'Page.HTML': 'page' });
    const s3 = fakeS3({ 'p/page.html': existing(4), 'p/stale.html': existing(1), 'p/folder/': existing(0) });

    await sync(s3.client, {
        sourcePath: source,
        destinationPath: `s3://${BUCKET}/p`,
        deleteMissing: true,
        rename: key => key.toLowerCase(),
    });

    expect(s3.deletes().map(call => deletedKeys(call.input))).toEqual([['p/stale.html']]);
    expect([...s3.objects.keys()].toSorted()).toEqual(['p/folder/', 'p/page.html']);
});

test('deleteMissing never deletes a sibling prefix or an object the filters leave out', async () => {
    const source = await createSource({ 'page.html': 'page', 'assets/app.js': 'asset', 'app.js.map': 'map' });
    const s3 = fakeS3({
        'static/stale.html': existing(1),
        'static/assets/old.js': existing(1),
        'static/old.js.map': existing(1),
        'static-other/keep.html': existing(1),
    });

    await sync(s3.client, {
        sourcePath: source,
        destinationPath: `s3://${BUCKET}/static`,
        deleteMissing: true,
        include: key => !key.endsWith('.map'),
        exclude: /^assets\//,
    });

    expect(s3.puts().map(call => call.input['Key'])).toEqual(['static/page.html']);
    expect([...s3.objects.keys()].toSorted()).toEqual([
        'static-other/keep.html',
        'static/assets/old.js',
        'static/old.js.map',
        'static/page.html',
    ]);
});

test('without deleteMissing nothing is deleted', async () => {
    const source = await createSource({ 'a.txt': 'a' });
    const s3 = fakeS3({ 'p/stale.txt': existing(1) });

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p` });

    expect(s3.deletes()).toEqual([]);
    expect(s3.objects.has('p/stale.txt')).toBe(true);
});

test('deletes in batches of at most 1000 keys', async () => {
    const source = await createSource({ 'a.txt': 'a' });
    const s3 = fakeS3(Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`p/stale-${i}`, existing(1)])));

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p`, deleteMissing: true });

    expect(s3.deletes().map(call => deletedKeys(call.input).length)).toEqual([1000, 1]);
});

test('include alone filters: only the files it matches are synced', async () => {
    const source = await createSource({ 'a.js': 'a', 'b.css': 'b', 'nested/c.js': 'c' });
    const s3 = fakeS3();

    await sync(s3.client, { sourcePath: source, destinationPath: `s3://${BUCKET}/p`, include: /\.js$/ });

    expect(
        s3
            .puts()
            .map(call => call.input['Key'])
            .toSorted(),
    ).toEqual(['p/a.js', 'p/nested/c.js']);
});

test('a file must pass include and not match exclude, which wins over include', async () => {
    const source = await createSource({ 'a.js': 'a', 'a.js.map': 'm', 'b.css': 'b', 'vendor/v.js': 'v' });
    const s3 = fakeS3();

    await sync(s3.client, {
        sourcePath: source,
        destinationPath: `s3://${BUCKET}/p`,
        include: key => key.includes('.js'),
        exclude: key => key.endsWith('.map') || key.startsWith('vendor/'),
    });

    expect(s3.puts().map(call => call.input['Key'])).toEqual(['p/a.js']);
});

test('the filters get the path relative to the source, before rename', async () => {
    const source = await createSource({ 'Dir/File.TXT': 'f' });
    const s3 = fakeS3();
    const seen: string[] = [];

    await sync(s3.client, {
        sourcePath: source,
        destinationPath: `s3://${BUCKET}/p`,
        rename: key => key.toLowerCase(),
        include: key => {
            seen.push(key);
            return true;
        },
    });

    expect(seen).toEqual(['Dir/File.TXT']);
    expect(s3.puts().map(call => call.input['Key'])).toEqual(['p/dir/file.txt']);
});

test('a destination that is not an s3:// URL is rejected', async () => {
    const s3 = fakeS3();

    await expect(sync(s3.client, { sourcePath: '.', destinationPath: 'bucket/prefix' })).rejects.toThrow('s3://');
});
