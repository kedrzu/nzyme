import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** Params of {@link spotifyPlaylistEdit}. */
export interface SpotifyPlaylistEditParams {
    /** The playlist's id. */
    playlist: string;
    name?: string;
    description?: string;
    /** Whether the playlist shows on the profile. */
    public?: boolean;
}

/**
 * Changes a playlist's name, description or visibility (`PUT /playlists/{playlist_id}`); what is left out
 * stays. Spotify only allows it for the account's own playlists: for any other, the answer is `false`.
 */
export async function spotifyPlaylistEdit(api: SpotifyApi, params: SpotifyPlaylistEditParams): Promise<boolean> {
    const result = await api({
        method: 'PUT',
        path: '/playlists/{playlist_id}',
        contentType: 'application/json',
        pathParams: { playlist_id: params.playlist },
        body: { name: params.name, description: params.description, public: params.public },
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
            throw new SpotifyError({ operation: 'playlist edit', status: result.status });
    }
}
