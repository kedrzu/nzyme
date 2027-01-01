import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** The most items Spotify takes in one removal. */
export const SPOTIFY_REMOVE_LIMIT = 100;

/** Params of {@link spotifyPlaylistItemsRemove}. */
export interface SpotifyPlaylistItemsRemoveParams {
    /** The playlist's id. */
    playlist: string;
    /** Track and episode URIs, at most {@link SPOTIFY_REMOVE_LIMIT}. */
    uris: string[];
}

/**
 * Takes items out of a playlist (`DELETE /playlists/{playlist_id}/items`), every occurrence of each URI.
 * One that is not there is ignored. Spotify only allows it for the account's own and collaborative
 * playlists: for any other, the answer is `false`.
 */
export async function spotifyPlaylistItemsRemove(
    api: SpotifyApi,
    params: SpotifyPlaylistItemsRemoveParams,
): Promise<boolean> {
    const result = await api({
        method: 'DELETE',
        path: '/playlists/{playlist_id}/items',
        contentType: 'application/json',
        pathParams: { playlist_id: params.playlist },
        body: { items: params.uris.map(uri => ({ uri })) },
    });
    // The spec declares no 404, but Spotify answers it for a playlist that does not exist or is not visible.
    if (result.response.status === 404) {
        return false;
    }

    switch (result.status) {
        case 200:
            return true;
        case 403:
            return false;
        default:
            throw new SpotifyError({ operation: 'playlist remove', status: result.status });
    }
}
