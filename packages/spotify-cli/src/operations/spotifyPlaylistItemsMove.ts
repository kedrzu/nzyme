import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** Params of {@link spotifyPlaylistItemsMove}. */
export interface SpotifyPlaylistItemsMoveParams {
    /** The playlist's id. */
    playlist: string;
    /** The zero-based index of the first item to move. */
    from: number;
    /** The zero-based index that item has afterwards. */
    to: number;
    /** How many consecutive items move together. */
    count: number;
}

/** What came of a move: `out-of-range` when the playlist has no such positions, `refused` when it is not the account's. */
export type SpotifyPlaylistMoveOutcome = 'done' | 'out-of-range' | 'refused';

/**
 * Moves consecutive items within a playlist (`PUT /playlists/{playlist_id}/items`). The same endpoint
 * replaces the whole content when given `uris`, so none are ever sent.
 */
export async function spotifyPlaylistItemsMove(
    api: SpotifyApi,
    params: SpotifyPlaylistItemsMoveParams,
): Promise<SpotifyPlaylistMoveOutcome> {
    const { playlist, from, to, count } = params;
    const result = await api({
        method: 'PUT',
        path: '/playlists/{playlist_id}/items',
        contentType: 'application/json',
        pathParams: { playlist_id: playlist },
        // Spotify counts the target before the items leave their place, so moving down skips over them.
        body: { range_start: from, range_length: count, insert_before: to > from ? to + count : to },
    });
    // The spec declares neither a 400 nor a 404, but Spotify answers both.
    switch (result.response.status) {
        case 200:
            return 'done';
        case 400:
            return 'out-of-range';
        case 403:
        case 404:
            return 'refused';
        default:
            throw new SpotifyError({ operation: 'playlist move', status: result.response.status });
    }
}
