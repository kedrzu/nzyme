import { assertNever } from '@nzyme/utils/assertNever.js';

import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';

/** One thing the player can be told. */
export type SpotifyPlayerAction =
    | { type: 'resume' }
    /** Plays an album, artist or playlist. */
    | { type: 'play-context'; uri: string }
    /** Plays these tracks and episodes, in this order. */
    | { type: 'play-items'; uris: string[] }
    | { type: 'pause' }
    | { type: 'next' }
    | { type: 'previous' }
    | { type: 'volume'; percent: number }
    | { type: 'shuffle'; on: boolean }
    /** Moves the playback to a device, keeping it playing or paused. */
    | { type: 'transfer'; deviceId: string };

/** Params of {@link spotifyPlayerSend}. */
export interface SpotifyPlayerSendParams {
    action: SpotifyPlayerAction;
    /** The device to act on; the active one by default. `transfer` names its own. */
    deviceId?: string;
}

/**
 * What came of a player action: `no-device` when nothing is active and no device was named (or the named
 * one is gone), `refused` when the account has no Premium or the player cannot do it now (pausing what is
 * already paused, a speaker without remote volume).
 */
export type SpotifyPlayerOutcome = 'done' | 'no-device' | 'refused';

/** Sends one action to the player (`/me/player` and below). */
export async function spotifyPlayerSend(
    api: SpotifyApi,
    params: SpotifyPlayerSendParams,
): Promise<SpotifyPlayerOutcome> {
    const { response } = await send(api, params);
    // The spec declares only a 204, but Spotify also answers other successes, and a 404 (`NO_ACTIVE_DEVICE`).
    if (response.ok) {
        return 'done';
    }

    switch (response.status) {
        case 404:
            return 'no-device';
        case 403:
            return 'refused';
        default:
            throw new SpotifyError({ operation: `player ${params.action.type}`, status: response.status });
    }
}

function send(api: SpotifyApi, { action, deviceId }: SpotifyPlayerSendParams): Promise<{ response: Response }> {
    const query = { device_id: deviceId };
    switch (action.type) {
        case 'resume':
            return api({ method: 'PUT', path: '/me/player/play', query, contentType: 'application/json' });
        case 'play-context':
            return api({
                method: 'PUT',
                path: '/me/player/play',
                query,
                contentType: 'application/json',
                body: { context_uri: action.uri },
            });
        case 'play-items':
            return api({
                method: 'PUT',
                path: '/me/player/play',
                query,
                contentType: 'application/json',
                body: { uris: action.uris },
            });
        case 'pause':
            return api({ method: 'PUT', path: '/me/player/pause', query });
        case 'next':
            return api({ method: 'POST', path: '/me/player/next', query });
        case 'previous':
            return api({ method: 'POST', path: '/me/player/previous', query });
        case 'volume':
            return api({
                method: 'PUT',
                path: '/me/player/volume',
                query: { ...query, volume_percent: action.percent },
            });
        case 'shuffle':
            return api({ method: 'PUT', path: '/me/player/shuffle', query: { ...query, state: action.on } });
        case 'transfer':
            return api({
                method: 'PUT',
                path: '/me/player',
                contentType: 'application/json',
                body: { device_ids: [action.deviceId] },
            });
        default:
            return assertNever(action);
    }
}
