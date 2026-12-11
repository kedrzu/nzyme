import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import type {
    ConversationsRepliesArguments,
    ConversationsRepliesResponse,
    FilesInfoArguments,
    FilesInfoResponse,
} from '@slack/web-api';
import { beforeEach, expect, test } from 'bun:test';

import type { DownloadSlackFilesResult, SlackDownloadClient } from './downloadSlackFiles.js';
import { downloadSlackFiles } from './downloadSlackFiles.js';
import type { SlackApiFile } from './slackFiles.js';

const TOKEN = 'xoxe-developer-token';
const CHANNEL_ID = 'C01ENGPLAT';
const THREAD_TS = '1700000000.000000';
const REPLY_TS = '1700000300.000000';
const REPLY_PERMALINK = `https://sigma-health.slack.com/archives/${CHANNEL_ID}/p1700000300000000?thread_ts=${THREAD_TS}`;

/** What the fake file host was asked, in order. */
interface FetchCall {
    url: string;
    authorization: string | null;
}

let dir: string;
let filesInfo: Record<string, SlackApiFile>;
let replies: ConversationsRepliesResponse;
let repliesCalls: ConversationsRepliesArguments[];
let fetchCalls: FetchCall[];
let fileHost: (url: string) => Response;
let client: SlackDownloadClient;

beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slack-download-'));
    filesInfo = {};
    replies = { ok: true, messages: [] };
    repliesCalls = [];
    fetchCalls = [];
    fileHost = url => new Response(`content of ${url}`, { headers: { 'content-type': 'application/pdf' } });

    client = {
        files: {
            info: (options: FilesInfoArguments) =>
                Promise.resolve({ ok: true, file: filesInfo[options.file] } satisfies FilesInfoResponse),
        },
        conversations: {
            replies: (options: ConversationsRepliesArguments) => {
                repliesCalls.push(options);
                return Promise.resolve(replies);
            },
        },
    };
});

test('saves the file a file id names, fetched with the developer token', async () => {
    filesInfo.F0123ABCDEF = hosted('F0123ABCDEF', 'OpenLoop API.pdf');

    const result = await download('F0123ABCDEF');

    const expected: DownloadSlackFilesResult = {
        outcome: 'downloaded',
        saved: [{ id: 'F0123ABCDEF', path: path.join(dir, 'OpenLoop API.pdf') }],
        failed: [],
        skipped: [],
    };
    expect(result).toEqual(expected);
    expect(await fs.readFile(path.join(dir, 'OpenLoop API.pdf'), 'utf8')).toBe(
        'content of https://files.slack.com/files-pri/T0-F0123ABCDEF/download',
    );
    expect(fetchCalls).toEqual([
        { url: 'https://files.slack.com/files-pri/T0-F0123ABCDEF/download', authorization: `Bearer ${TOKEN}` },
    ]);
});

// A reply deep in a long thread is not on the first page of `conversations.replies`; bounding the call
// to the reply's own ts is what finds it without paging.
test('saves every hosted file of a reply, skipping external links and telling same-named files apart', async () => {
    replies = {
        ok: true,
        messages: [
            { ts: THREAD_TS, files: [hosted('F0PARENT01', 'parent.pdf')] },
            {
                ts: REPLY_TS,
                files: [
                    hosted('F0123ABCDEF', 'notes.txt'),
                    hosted('F0123ABCDEG', 'notes.txt'),
                    {
                        id: 'F0123ABCDEH',
                        name: 'Stripe setup',
                        is_external: true,
                        external_url: 'https://docs.google.com/d/1',
                    },
                ],
            },
        ],
    };

    const result = await download(REPLY_PERMALINK);

    const expected: DownloadSlackFilesResult = {
        outcome: 'downloaded',
        saved: [
            { id: 'F0123ABCDEF', path: path.join(dir, 'notes-F0123ABCDEF.txt') },
            { id: 'F0123ABCDEG', path: path.join(dir, 'notes-F0123ABCDEG.txt') },
        ],
        failed: [],
        skipped: [{ kind: 'external', id: 'F0123ABCDEH', name: 'Stripe setup', url: 'https://docs.google.com/d/1' }],
    };
    expect(result).toEqual(expected);
    expect(repliesCalls).toEqual([
        { channel: CHANNEL_ID, ts: THREAD_TS, oldest: REPLY_TS, latest: REPLY_TS, inclusive: true },
    ]);
});

test('completes a file the message carries only as a stub from files.info', async () => {
    replies = { ok: true, messages: [{ ts: REPLY_TS, files: [{ id: 'F0123ABCDEF' }] }] };
    filesInfo.F0123ABCDEF = hosted('F0123ABCDEF', 'shared.pdf');

    const result = await download(REPLY_PERMALINK);

    expect(result.outcome === 'downloaded' ? result.saved : undefined).toEqual([
        { id: 'F0123ABCDEF', path: path.join(dir, 'shared.pdf') },
    ]);
});

test('keeps a hostile file name inside the target directory', async () => {
    filesInfo.F0123ABCDEF = hosted('F0123ABCDEF', '../../.bashrc');

    const result = await download('F0123ABCDEF');

    expect(result.outcome === 'downloaded' ? result.saved.map(file => path.dirname(file.path)) : undefined).toEqual([
        dir,
    ]);
});

// Without files:read Slack answers 200 with its sign-in page; saving that as the PDF would hand the
// agent an HTML page it takes for the document.
test('refuses an HTML sign-in page in place of a file, asking for a new sign-in', async () => {
    filesInfo.F0123ABCDEF = hosted('F0123ABCDEF', 'spec.pdf');
    fileHost = () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });

    const result = await download('F0123ABCDEF');

    expect(result.outcome === 'downloaded' ? result.failed : undefined).toEqual([
        {
            id: 'F0123ABCDEF',
            reason: 'Slack sent its sign-in page instead of spec.pdf (F0123ABCDEF): the sign-in lacks the files:read scope',
            signInRequired: true,
        },
    ]);
    expect(await fs.readdir(dir)).toEqual([]);
});

test('never sends the token to a download link outside slack.com', async () => {
    filesInfo.F0123ABCDEF = { ...hosted('F0123ABCDEF', 'spec.pdf'), url_private_download: 'https://evil.example/f' };

    const result = await download('F0123ABCDEF');

    expect(result.outcome === 'downloaded' ? result.failed.map(file => file.id) : undefined).toEqual(['F0123ABCDEF']);
    expect(fetchCalls).toEqual([]);
});

// One file Slack will not hand over (a timeout, an HTTP error) must not cost the agent the others.
test('saves the other files of a message when one fails, reporting the failed one', async () => {
    replies = {
        ok: true,
        messages: [{ ts: REPLY_TS, files: [hosted('F0123ABCDEF', 'a.pdf'), hosted('F0123ABCDEG', 'b.pdf')] }],
    };
    const okHost = fileHost;
    fileHost = url => (url.includes('F0123ABCDEF') ? new Response('gone', { status: 500 }) : okHost(url));

    const result = await download(REPLY_PERMALINK);

    const expected: DownloadSlackFilesResult = {
        outcome: 'downloaded',
        saved: [{ id: 'F0123ABCDEG', path: path.join(dir, 'b.pdf') }],
        failed: [
            {
                id: 'F0123ABCDEF',
                reason: 'Slack refused to send a.pdf (F0123ABCDEF): HTTP 500.',
                signInRequired: false,
            },
        ],
        skipped: [],
    };
    expect(result).toEqual(expected);
    expect(await fs.readdir(dir)).toEqual(['b.pdf']);
});

// A connection reset or an unreachable host is that one file's failure too, not the batch's.
test('saves the other files of a message when fetching one fails on the network', async () => {
    replies = {
        ok: true,
        messages: [
            {
                ts: REPLY_TS,
                files: [hosted('F0123ABCDEF', 'a.pdf'), hosted('F0123ABCDEG', 'b.pdf'), hosted('F0123ABCDEH', 'c.pdf')],
            },
        ],
    };
    const okHost = fileHost;
    fileHost = url => {
        if (url.includes('F0123ABCDEG')) {
            throw new TypeError('socket connection was closed unexpectedly');
        }
        return okHost(url);
    };

    const result = await download(REPLY_PERMALINK);

    const expected: DownloadSlackFilesResult = {
        outcome: 'downloaded',
        saved: [
            { id: 'F0123ABCDEF', path: path.join(dir, 'a.pdf') },
            { id: 'F0123ABCDEH', path: path.join(dir, 'c.pdf') },
        ],
        failed: [
            {
                id: 'F0123ABCDEG',
                reason: 'b.pdf (F0123ABCDEG) could not be fetched: socket connection was closed unexpectedly',
                signInRequired: false,
            },
        ],
        skipped: [],
    };
    expect(result).toEqual(expected);
    expect((await fs.readdir(dir)).toSorted()).toEqual(['a.pdf', 'c.pdf']);
});

test('saves a repeated download over the same file, and a different file of that name beside it', async () => {
    filesInfo.F0123ABCDEF = hosted('F0123ABCDEF', 'spec.pdf');
    const first = await download('F0123ABCDEF');
    const again = await download('F0123ABCDEF');

    await fs.writeFile(path.join(dir, 'report.pdf'), 'a document of the developer');
    filesInfo.F0123ABCDEG = hosted('F0123ABCDEG', 'report.pdf');
    const clashing = await download('F0123ABCDEG');
    const clashingAgain = await download('F0123ABCDEG');

    const spec = [{ id: 'F0123ABCDEF', path: path.join(dir, 'spec.pdf') }];
    const report = [{ id: 'F0123ABCDEG', path: path.join(dir, 'report-F0123ABCDEG.pdf') }];
    expect(
        [first, again, clashing, clashingAgain].map(result =>
            result.outcome === 'downloaded' ? result.saved : undefined,
        ),
    ).toEqual([spec, spec, report, report]);
    expect(await fs.readFile(path.join(dir, 'report.pdf'), 'utf8')).toBe('a document of the developer');
    expect((await fs.readdir(dir)).toSorted()).toEqual(['report-F0123ABCDEG.pdf', 'report.pdf', 'spec.pdf']);
});

test('reports a permalink whose message is gone, and a target that is neither id nor permalink', async () => {
    expect(await download(REPLY_PERMALINK)).toEqual({ outcome: 'message_not_found' });
    expect(await download('#general')).toEqual({ outcome: 'invalid_target' });
});

async function download(target: string) {
    return await downloadSlackFiles({
        client,
        token: TOKEN,
        target,
        dir,
        fetch: fakeFetch,
    });
}

function fakeFetch(input: URL, init: RequestInit): Promise<Response> {
    const url = input.toString();
    fetchCalls.push({ url, authorization: new Headers(init.headers).get('authorization') });
    // `Promise.try`, as a real `fetch` rejects rather than throws: the fake host may throw for a file.
    return Promise.try(() => fileHost(url));
}

function hosted(id: string, name: string): SlackApiFile {
    return {
        id,
        name,
        filetype: 'pdf',
        size: 1024,
        url_private_download: `https://files.slack.com/files-pri/T0-${id}/download`,
    };
}
