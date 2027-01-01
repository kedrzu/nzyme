import { UsageError } from '@nzyme/cli-core';

import type { SpotifyPlayerAction } from '../operations/spotifyPlayerSend.js';
import { parseSpotifyReference } from './parseSpotifyId.js';
import { parseSpotifyPlayableUri } from './parseSpotifyPlayableUri.js';

/**
 * What `play` starts: nothing given resumes, one album, artist or playlist plays as a whole, and tracks
 * and episodes play in the order given. Spotify cannot mix the two kinds in one call.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseSpotifyPlayTarget(values: string[]): SpotifyPlayerAction {
    const [first] = values;
    if (first === undefined) {
        return { type: 'resume' };
    }

    const named = parseSpotifyReference(first);
    switch (named?.type) {
        case 'album':
        case 'artist':
        case 'playlist':
            if (values.length > 1) {
                throw new UsageError('Play one album, artist or playlist, or any number of tracks and episodes.');
            }

            return { type: 'play-context', uri: `spotify:${named.type}:${named.id}` };
        default:
            return { type: 'play-items', uris: values.map(parseSpotifyPlayableUri) };
    }
}
