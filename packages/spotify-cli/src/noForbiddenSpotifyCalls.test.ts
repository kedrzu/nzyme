import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The sign-in scopes would allow unsaving, unfollowing and emptying playlists, and the generated client
// declares every endpoint. Only the code keeps the commands from it, so the files that change or remove
// anything are listed here. Comments count too: a mention is either a call or an invitation to write one.
const ALLOWED: Record<string, string[]> = {
    DELETE: ['operations/spotifyPlaylistItemsRemove.ts'],
    PUT: [
        'operations/spotifyLibrarySave.ts',
        'operations/spotifyPlayerSend.ts',
        'operations/spotifyPlaylistEdit.ts',
        'operations/spotifyPlaylistItemsMove.ts',
    ],
};

test.each(Object.entries(ALLOWED))('only the listed Spotify sources name the %s method', async (method, allowed) => {
    const sources = (await readPackageSources(import.meta.dir)).filter(({ file }) => file !== 'schema.gen.ts');

    const found = sources
        .filter(({ text }) => text.includes(`'${method}'`) || text.includes(`"${method}"`))
        .map(({ file }) => file);

    expect(found.toSorted()).toEqual(allowed.toSorted());
});
