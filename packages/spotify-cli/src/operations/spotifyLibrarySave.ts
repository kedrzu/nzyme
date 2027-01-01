import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** The most items Spotify takes in one save. */
export const SPOTIFY_SAVE_LIMIT = 40;

/** Params of {@link spotifyLibrarySave}. */
export interface SpotifyLibrarySaveParams {
    /** Track and album URIs, at most {@link SPOTIFY_SAVE_LIMIT}. */
    uris: string[];
}

/** Saves tracks and albums to the account's library (`PUT /me/library`). */
export async function spotifyLibrarySave(api: SpotifyApi, params: SpotifyLibrarySaveParams): Promise<void> {
    const result = await api({ method: 'PUT', path: '/me/library', query: { uris: params.uris.join(',') } });
    if (!result.response.ok) {
        throw new SpotifyError({ operation: 'library save', status: result.status });
    }
}
