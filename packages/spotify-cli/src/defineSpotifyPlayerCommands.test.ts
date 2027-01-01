import { afterEach, expect, test } from 'bun:test';

import { createMemoryStore } from '@nzyme/secrets/__fixtures__/createMemoryStore.js';

import type { FakeSpotify } from './__fixtures__/fakeSpotify.js';
import { apiError, startFakeSpotify } from './__fixtures__/fakeSpotify.js';
import { runSpotifyCommand, SPOTIFY_TOKEN, testTokenValue } from './__fixtures__/spotifyTestCli.js';

const ID = '4iV5W9uYEdYUVa79Axb7Rh';
const TRACK = `spotify:track:${ID}`;
const MARK = 'Made by acme';
const DEVICES = [
    { id: 'd1', name: 'MacBook', type: 'Computer', is_active: true, is_restricted: false, volume_percent: 40 },
    { id: 'd2', name: 'Kuchnia', type: 'Speaker', is_active: false, is_restricted: false, volume_percent: 0 },
    { id: 'd3', name: 'Kuchnia TV', type: 'TV', is_active: false, is_restricted: true, volume_percent: null },
    { id: null, name: 'Ghost', type: 'Speaker', is_active: false, is_restricted: false, volume_percent: 1 },
];

const fakes: FakeSpotify[] = [];

afterEach(async () => {
    const stopped = fakes.splice(0);
    await Promise.all(stopped.map(spotify => spotify.stop()));
    for (const spotify of stopped) {
        expect(spotify.violations).toEqual([]);
    }
});

test('devices prints the ones that can be targeted', async () => {
    const result = await run(player(), ['devices']);

    expect(result).toMatchObject({
        exitCode: 0,
        stdout: 'd1\tMacBook\tComputer\tactive\t40\nd2\tKuchnia\tSpeaker\tidle\t0\nd3\tKuchnia TV\tTV\tidle\t\n',
    });
});

test.each<[string, string, string, Record<string, string>, unknown, string]>([
    ['play', 'PUT', '/me/player/play', {}, undefined, 'Playing.'],
    [
        `play https://open.spotify.com/playlist/${ID}?si=x --device kuchnia`,
        'PUT',
        '/me/player/play',
        { device_id: 'd2' },
        { context_uri: `spotify:playlist:${ID}` },
        'Playing.',
    ],
    [
        `play ${TRACK} spotify:episode:${ID}`,
        'PUT',
        '/me/player/play',
        {},
        { uris: [TRACK, `spotify:episode:${ID}`] },
        'Playing.',
    ],
    ['pause', 'PUT', '/me/player/pause', {}, undefined, 'Paused.'],
    ['next', 'POST', '/me/player/next', {}, undefined, 'Skipped to the next track.'],
    [
        'previous --device d2',
        'POST',
        '/me/player/previous',
        { device_id: 'd2' },
        undefined,
        'Went back to the previous track.',
    ],
    ['volume 0', 'PUT', '/me/player/volume', { volume_percent: '0' }, undefined, 'Volume 0%.'],
    ['shuffle off', 'PUT', '/me/player/shuffle', { state: 'false' }, undefined, 'Shuffle off.'],
    ['transfer macb', 'PUT', '/me/player', {}, { device_ids: ['d1'] }, 'Playback is on MacBook.'],
])('%s', async (line, method, path, query, body, stdout) => {
    const spotify = player();

    const result = await run(spotify, line.split(' '));

    expect(result).toMatchObject({ exitCode: 0, stdout: `${stdout}\n` });
    expect(changes(spotify)).toEqual([{ method, path, query: new URLSearchParams(query), body }]);
});

test('a player answer other than 204 is a success too', async () => {
    const result = await run(
        player(() => new Response('ok', { status: 200 })),
        ['pause'],
    );

    expect(result).toMatchObject({ exitCode: 0, stdout: 'Paused.\n' });
});

test.each([
    [404, 'No active device'],
    [403, 'Spotify refused'],
    [500, 'HTTP 500'],
])('a player answer %d fails with "%s"', async (status, message) => {
    const result = await run(
        player(() => apiError(status, 'Player command failed')),
        ['play'],
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.errors).toContain(message);
});

test.each([
    ['transfer Salon', 'Spotify sees: MacBook (d1)'],
    ['transfer uch', 'matches several devices'],
    ['transfer d3', 'does not accept remote control'],
])('%s is refused before anything is sent to the player', async (line, message) => {
    const spotify = player();

    const result = await run(spotify, line.split(' '));

    expect(result.exitCode).not.toBe(0);
    expect(result.errors).toContain(message);
    expect(changes(spotify)).toEqual([]);
});

test.each([
    ['volume 101'],
    ['volume loud'],
    ['shuffle maybe'],
    [`play spotify:album:${ID} ${TRACK}`],
    [`play ${ID}`],
    [`save spotify:artist:${ID}`],
    [`save ${Array.from({ length: 41 }, () => TRACK).join(' ')}`],
    ['playlist edit p1'],
    ['playlist move p1 0 2'],
    [`playlist remove p1 spotify:album:${ID}`],
    [`playlist remove p1 ${Array.from({ length: 101 }, () => TRACK).join(' ')}`],
])('"%s" is a UsageError before any request', async line => {
    const spotify = player();

    const result = await run(spotify, line.split(' '));

    expect(result.exitCode).not.toBe(0);
    expect(spotify.requests).toEqual([]);
});

test('save puts the URIs as one comma list', async () => {
    const spotify = fake((_request, path) =>
        path === '/me/library' ? new Response(null, { status: 200 }) : undefined,
    );

    const result = await run(spotify, ['save', TRACK, `https://open.spotify.com/album/${ID}`]);

    expect(result).toMatchObject({ exitCode: 0, stdout: 'Saved 2 items to the library.\n' });
    expect(changes(spotify)[0]?.query.getAll('uris')).toEqual([`${TRACK},spotify:album:${ID}`]);
});

test.each([
    ['Slow songs', 'Slow songs Made by acme'],
    [undefined, 'Made by acme'],
])('playlist create ends the description %p with the mark', async (given, sent) => {
    const spotify = fake((_request, path) =>
        path === '/me/playlists'
            ? Response.json({ uri: 'spotify:playlist:n1', name: 'Mix', owner: { id: 'owner' } }, { status: 201 })
            : undefined,
    );

    await run(spotify, ['playlist', 'create', 'Mix', ...(given ? ['--description', given] : [])], MARK);

    expect(changes(spotify)[0]?.body).toMatchObject({ description: sent });
});

test.each([
    ['Old Made by acme', 'New Made by acme'],
    ['Old', 'New'],
])('playlist edit of a playlist described "%s" sends "%s"', async (current, sent) => {
    const spotify = playlist(current);

    const result = await run(spotify, ['playlist', 'edit', 'p1', '--description', 'New', '--no-public'], MARK);

    expect(result).toMatchObject({ exitCode: 0, stdout: 'Edited spotify:playlist:p1.\n' });
    expect(changes(spotify)).toEqual([
        {
            method: 'PUT',
            path: '/playlists/p1',
            query: new URLSearchParams(),
            body: { description: sent, public: false },
        },
    ]);
});

test.each([
    // Down: Spotify counts the target with the moved items still in place.
    ['2 5 --count 2', { range_start: 1, range_length: 2, insert_before: 6 }],
    ['5 1', { range_start: 4, range_length: 1, insert_before: 0 }],
])('playlist move %s', async (line, body) => {
    const spotify = playlist('');

    const result = await run(spotify, ['playlist', 'move', 'p1', ...line.split(' ')]);

    expect(result.exitCode).toBe(0);
    expect(changes(spotify)[0]?.body).toEqual(body);
});

test('playlist remove takes items out of a playlist carrying the mark', async () => {
    const spotify = playlist('Slow songs Made by acme');

    const result = await run(spotify, ['playlist', 'remove', 'p1', TRACK], MARK);

    expect(result).toMatchObject({ exitCode: 0, stdout: `No longer in spotify:playlist:p1: ${TRACK}\n` });
    expect(changes(spotify)).toEqual([
        {
            method: 'DELETE',
            path: '/playlists/p1/items',
            query: new URLSearchParams(),
            body: { items: [{ uri: TRACK }] },
        },
    ]);
});

test.each([
    ['without the mark', 'Mine', MARK],
    ['when the CLI has no mark', 'Mine', undefined],
])('playlist remove %s needs --any-playlist', async (_name, description, mark) => {
    const spotify = playlist(description);

    const refused = await run(spotify, ['playlist', 'remove', 'p1', TRACK], mark);

    expect(refused.exitCode).not.toBe(0);
    expect(refused.errors).toContain('--any-playlist');
    expect(changes(spotify)).toEqual([]);

    const allowed = await run(spotify, ['playlist', 'remove', 'p1', TRACK, '--any-playlist'], mark);

    expect(allowed.exitCode).toBe(0);
    expect(changes(spotify)).toHaveLength(1);
});

function changes(spotify: FakeSpotify) {
    return spotify.requests.filter(({ method }) => method !== 'GET');
}

/** A playlist `p1` with this description, taking every change. */
function playlist(description: string) {
    return fake((request, path) => {
        if (path === '/playlists/p1' && request.method === 'GET') {
            return Response.json({ description });
        }

        return path.startsWith('/playlists/p1') ? Response.json({ snapshot_id: 's' }) : undefined;
    });
}

/** An account with {@link DEVICES}, answering every player action alike. */
function player(answer = () => new Response(null, { status: 204 })) {
    return fake((_request, path) => {
        if (path === '/me/player/devices') {
            return Response.json({ devices: DEVICES });
        }

        return path.startsWith('/me/player') ? answer() : undefined;
    });
}

function fake(api: (request: Request, path: string) => Response | undefined) {
    const spotify = startFakeSpotify({ api });
    fakes.push(spotify);
    return spotify;
}

function run(spotify: FakeSpotify, args: string[], playlistMark?: string) {
    const store = createMemoryStore({ id: 'only', data: { [SPOTIFY_TOKEN.name]: testTokenValue() }, persist: true });
    return runSpotifyCommand({
        args: ['spotify', ...args],
        stores: [store.store],
        endpoints: spotify.endpoints,
        playlistMark,
    });
}
