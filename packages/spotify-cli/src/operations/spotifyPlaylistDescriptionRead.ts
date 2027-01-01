import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** Params of {@link spotifyPlaylistDescriptionRead}. */
export interface SpotifyPlaylistDescriptionReadParams {
    /** The playlist's id. */
    playlist: string;
}

/**
 * Reads a playlist's description (`GET /playlists/{playlist_id}`), empty when it has none. `undefined`
 * for a playlist that does not exist or is not visible to the account.
 */
export async function spotifyPlaylistDescriptionRead(
    api: SpotifyApi,
    params: SpotifyPlaylistDescriptionReadParams,
): Promise<string | undefined> {
    const result = await api({
        method: 'GET',
        path: '/playlists/{playlist_id}',
        pathParams: { playlist_id: params.playlist },
        query: { fields: 'description' },
    });
    // The spec declares no 404, but Spotify answers it for a playlist that does not exist or is not visible.
    if (result.response.status === 404) {
        return undefined;
    }

    switch (result.status) {
        case 200:
            return result.data.description ?? '';
        case 403:
            return undefined;
        default:
            throw new SpotifyError({ operation: 'playlist read', status: result.status });
    }
}
