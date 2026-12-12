import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { WebClient } from '@slack/web-api';

import { insertFileNameSuffix } from '@nzyme/node-utils/insertFileNameSuffix.js';
import { safeFileName } from '@nzyme/node-utils/safeFileName.js';
import { uniqueSafeFileName } from '@nzyme/node-utils/uniqueSafeFileName.js';
import { parseSlackPermalink } from '@nzyme/slack/utils/parseSlackPermalink.js';
import { assert } from '@nzyme/utils/assert.js';
import { isErrorCode } from '@nzyme/utils/isErrorCode.js';
import { withTimeout } from '@nzyme/utils/withTimeout.js';

import { SlackFileDownloadError } from './SlackFileDownloadError.js';
import type { SlackFileRecord, SlackHostedFileRecord } from './slackFiles.js';
import { toSlackFileRecord, toSlackFileRecords } from './slackFiles.js';

/**
 * How long one file may take to arrive, body included. Generous next to the API calls' 10 s: a file
 * is a document, not a JSON answer, but a hung transfer must still end.
 */
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** A Slack file id: `F` and Slack's id alphabet. */
const SLACK_FILE_ID_PATTERN = /^F[A-Z0-9]{8,}$/;

/** The subset of `WebClient` a download needs — narrow enough that a test can pass a plain fake. */
export interface SlackDownloadClient {
    files: Pick<WebClient['files'], 'info'>;
    conversations: Pick<WebClient['conversations'], 'replies'>;
}

/** Params of {@link downloadSlackFiles}. */
export interface DownloadSlackFilesParams {
    client: SlackDownloadClient;
    /** The developer's token, sent to Slack's file host and nowhere else. */
    token: string;
    /** A file id (`F…`) or a message permalink. */
    target: string;
    /** The directory the files are written to; created when missing. */
    dir: string;
    /** The global `fetch`, or a fake file host in a test. */
    fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

/** A file written to disk. */
export interface SavedSlackFile {
    id: string;
    path: string;
}

/** A Slack-hosted file that could not be fetched; the other files of the download are still saved. */
export interface FailedSlackFile {
    id: string;
    /** Why, naming the file — printable as it is. */
    reason: string;
    /** Signing in again fixes it: the token lacks the `files:read` scope. */
    signInRequired: boolean;
}

/**
 * The outcome of a download.
 * - `invalid_target` — neither a file id nor a message permalink.
 * - `message_not_found` — the permalink's message is not in its conversation any more.
 * - `downloaded` — the Slack-hosted files were fetched, each one into `saved` or, when Slack would not
 *   hand it over, into `failed`; `skipped` lists the rest (external links, deleted files). All three
 *   can be empty: a message without files.
 */
export type DownloadSlackFilesResult =
    | { outcome: 'invalid_target' }
    | { outcome: 'message_not_found' }
    | { outcome: 'downloaded'; saved: SavedSlackFile[]; failed: FailedSlackFile[]; skipped: SlackFileRecord[] };

/**
 * Saves a Slack-hosted file — or every file of a message — into `dir`, with the developer's token.
 * File names come from Slack, so each goes through `safeFileName` and must land directly in `dir`;
 * two files of one message with the same name are told apart by their ids. A file already in `dir`
 * under that name is never lost: the same bytes are saved over it, so a repeated download is
 * idempotent, and different bytes go to `<name>-<file id><ext>` beside it. One file failing does not
 * stop the others.
 */
export async function downloadSlackFiles(params: DownloadSlackFilesParams): Promise<DownloadSlackFilesResult> {
    const { client, target } = params;

    const files = await resolveFiles(client, target.trim());
    if (files.outcome !== 'found') {
        return { outcome: files.outcome };
    }

    const hosted: SlackHostedFileRecord[] = [];
    const skipped: SlackFileRecord[] = [];
    for (const file of files.records) {
        const complete = file.kind === 'hosted' && !file.downloadUrl ? await fetchFileInfo(client, file.id) : file;
        if (complete?.kind === 'hosted') {
            hosted.push(complete);
        } else {
            skipped.push(complete ?? file);
        }
    }

    const dir = path.resolve(params.dir);
    await fs.mkdir(dir, { recursive: true });

    const saved: SavedSlackFile[] = [];
    const failed: FailedSlackFile[] = [];
    for (const file of hosted) {
        const name = uniqueSafeFileName({
            name: file.name,
            fallback: file.id,
            others: hosted
                .filter(other => other.id !== file.id)
                .map(other => ({ name: other.name, fallback: other.id })),
            suffix: file.id,
        });
        const dest = path.join(dir, name);
        // Where the file goes when a different one holds `dest`: named by its id, so only this Slack
        // file ever lands there.
        const aside = path.join(dir, insertFileNameSuffix(safeFileName(file.name, file.id), file.id));
        assert(
            path.dirname(dest) === dir && path.dirname(aside) === dir,
            'safeFileName produced a name that leaves the download directory',
        );

        let content: Buffer;
        try {
            content = await fetchFileContent({ ...params, file });
        } catch (error) {
            if (!(error instanceof SlackFileDownloadError)) {
                throw error;
            }
            failed.push({ id: file.id, reason: error.message, signInRequired: error.signInRequired });
            continue;
        }

        const savedPath = await writeFileKeepingOther({ dest, aside, content });
        saved.push({ id: file.id, path: savedPath });
    }

    return { outcome: 'downloaded', saved, failed, skipped };
}

interface WriteFileKeepingOtherParams {
    dest: string;
    /** Written instead when `dest` holds a different file; overwritten freely. */
    aside: string;
    content: Buffer;
}

/**
 * Writes `content` to `dest` unless a different file is already there — read through the filesystem,
 * so a case-insensitive disk reports a name differing only in case as the same file — and then to
 * `aside` instead. Returns the path written.
 */
async function writeFileKeepingOther(params: WriteFileKeepingOtherParams): Promise<string> {
    const { dest, aside, content } = params;
    const existing = await fs.readFile(dest).catch((error: unknown) => {
        if (isErrorCode(error, 'ENOENT')) {
            return undefined;
        }
        throw error;
    });

    const target = existing && !existing.equals(content) ? aside : dest;
    await fs.writeFile(target, content);
    return target;
}

type ResolvedFiles =
    | { outcome: 'found'; records: SlackFileRecord[] }
    | { outcome: 'invalid_target' | 'message_not_found' };

/** The files a target names: the one file of an id, or every file of a permalink's message. */
async function resolveFiles(client: SlackDownloadClient, target: string): Promise<ResolvedFiles> {
    if (SLACK_FILE_ID_PATTERN.test(target)) {
        const file = await fetchFileInfo(client, target);
        return { outcome: 'found', records: file ? [file] : [] };
    }

    const link = parseSlackPermalink(target);
    if (!link) {
        return { outcome: 'invalid_target' };
    }

    // Anchored on the thread root, bounded to the one message: a reply deep in a long thread is
    // found without paging, and Slack returns the root first, so the message is picked by its ts.
    const response = await client.conversations.replies({
        channel: link.channelId,
        ts: link.threadTs ?? link.ts,
        oldest: link.ts,
        latest: link.ts,
        inclusive: true,
    });
    const message = response.messages?.find(candidate => candidate.ts === link.ts);
    if (!message) {
        return { outcome: 'message_not_found' };
    }

    return { outcome: 'found', records: toSlackFileRecords(message.files) };
}

/** The full record of a file from `files.info` — a message may carry only a stub of it. */
async function fetchFileInfo(client: SlackDownloadClient, fileId: string): Promise<SlackFileRecord | undefined> {
    const response = await client.files.info({ file: fileId });
    return response.file ? toSlackFileRecord(response.file) : undefined;
}

interface FetchFileContentParams extends DownloadSlackFilesParams {
    file: SlackHostedFileRecord;
}

/**
 * Fetches a file's bytes with the developer's token. The token goes only to an `https` Slack host,
 * whatever URL the API handed back. Without `files:read` Slack answers 200 with its HTML sign-in page
 * rather than an error, so an HTML answer for a file that is not HTML is refused instead of saved.
 */
async function fetchFileContent(params: FetchFileContentParams): Promise<Buffer> {
    const { file, token } = params;
    const url = new URL(assertDownloadUrl(file));
    if (url.protocol !== 'https:' || !(url.hostname === 'slack.com' || url.hostname.endsWith('.slack.com'))) {
        throw new SlackFileDownloadError(
            `Slack gave ${file.name} (${file.id}) a download link outside slack.com; refusing to send the token there.`,
            { fileId: file.id },
            { signInRequired: false },
        );
    }

    return await withTimeout({
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
        operation: async signal => {
            const response = await failingAsFile(file, () =>
                params.fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal }),
            );
            if (!response.ok) {
                throw new SlackFileDownloadError(
                    `Slack refused to send ${file.name} (${file.id}): HTTP ${response.status}.`,
                    { fileId: file.id, status: response.status },
                    { signInRequired: false },
                );
            }

            const contentType = response.headers.get('content-type') ?? '';
            if (contentType.startsWith('text/html') && !isHtmlFile(file)) {
                throw new SlackFileDownloadError(
                    `Slack sent its sign-in page instead of ${file.name} (${file.id}): the sign-in lacks the files:read scope`,
                    { fileId: file.id, contentType },
                    { signInRequired: true },
                );
            }

            return Buffer.from(await failingAsFile(file, () => response.arrayBuffer()));
        },
        onTimeout: () => {
            throw new SlackFileDownloadError(
                `${file.name} (${file.id}) did not arrive within ${DOWNLOAD_TIMEOUT_MS / 1000} s.`,
                { fileId: file.id },
                { signInRequired: false },
            );
        },
    });
}

/**
 * Runs one network step of a file's fetch, turning its failure — a host that cannot be reached, a
 * transfer broken mid-way — into that file's own failure, so the rest of the download goes on.
 */
async function failingAsFile<T>(file: SlackHostedFileRecord, step: () => Promise<T>): Promise<T> {
    try {
        return await step();
    } catch (error) {
        throw new SlackFileDownloadError(
            `${file.name} (${file.id}) could not be fetched: ${error instanceof Error ? error.message : String(error)}`,
            { fileId: file.id, cause: error },
            { signInRequired: false },
        );
    }
}

function assertDownloadUrl(file: SlackHostedFileRecord): string {
    if (!file.downloadUrl) {
        throw new SlackFileDownloadError(
            `Slack gave no download link for ${file.name} (${file.id}).`,
            { fileId: file.id },
            { signInRequired: false },
        );
    }
    return file.downloadUrl;
}

function isHtmlFile(file: SlackHostedFileRecord): boolean {
    return /\.html?$/i.test(file.name) || file.type?.toLowerCase() === 'html';
}
