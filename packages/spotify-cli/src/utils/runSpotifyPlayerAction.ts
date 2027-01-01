import { UsageError } from '@nzyme/cli-core';

import type { SpotifyApi } from '../createSpotifyApi.js';
import { spotifyDevicesList } from '../operations/spotifyDevicesList.js';
import type { SpotifyPlayerAction } from '../operations/spotifyPlayerSend.js';
import { spotifyPlayerSend } from '../operations/spotifyPlayerSend.js';
import { findSpotifyDevice } from './findSpotifyDevice.js';

/** Params of {@link runSpotifyPlayerAction}. */
export interface RunSpotifyPlayerActionParams {
    action: SpotifyPlayerAction;
    /** The `--device` of the command, a name or an id; the active device when left out. */
    device: string | undefined;
    /** The command path prefix, for naming `devices` in an error. */
    prefix: string;
}

/**
 * Sends a player action for a command. What the person can fix (no active device, no Premium, an action
 * the player cannot do now) is a `UsageError`.
 */
export async function runSpotifyPlayerAction(api: SpotifyApi, params: RunSpotifyPlayerActionParams): Promise<void> {
    const { action, device, prefix } = params;
    const deviceId = device === undefined ? undefined : findSpotifyDevice(await spotifyDevicesList(api), device).id;

    switch (await spotifyPlayerSend(api, { action, deviceId })) {
        case 'done':
            return;
        case 'no-device':
            throw new UsageError(
                `No active device. List them with \`${prefix} devices\` and start with \`${prefix} play --device <name>\`.`,
            );
        case 'refused':
            throw new UsageError(
                'Spotify refused: the player cannot do this now (already paused or playing, nothing to skip to, ' +
                    'a device without remote volume), or the account has no Premium.',
            );
    }
}
