import { expect, test } from 'bun:test';

import { readPackageSources } from '@nzyme/node-utils/readPackageSources.js';

// The sign-in scopes allow adding only, but the generated client declares every endpoint, removal included.
// Only the code keeps the commands from `DELETE` and `PUT`. Comments count too: a mention is either a
// call or an invitation to write one.
const FORBIDDEN = ["'DELETE'", '"DELETE"', "'PUT'", '"PUT"'];

test('no Spotify source names the DELETE or PUT method', async () => {
    const sources = (await readPackageSources(import.meta.dir)).filter(({ file }) => file !== 'schema.gen.ts');

    const found = sources.flatMap(({ file, text }) =>
        FORBIDDEN.filter(name => text.includes(name)).map(name => `${file}: ${name}`),
    );

    const files = sources.map(source => source.file);
    expect(files).toContain('defineSpotifyPlaylistCreateCommand.ts');
    expect(files).toContain('defineSpotifyPlaylistAddCommand.ts');
    expect(files).toContain('defineSpotifyQueueAddCommand.ts');
    expect(files).toContain('operations/spotifyPlaylistItemsAdd.ts');
    expect(found).toEqual([]);
});
