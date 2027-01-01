import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import { spotifyDevicesList } from './operations/spotifyDevicesList.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { findSpotifyDevice } from './utils/findSpotifyDevice.js';
import { runSpotifyPlayerAction } from './utils/runSpotifyPlayerAction.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> transfer <device>`: moves playback to another device.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyTransferCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyTransferCommand extends Command {
        static override paths = [[...prefix.split(' '), 'transfer']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Move playback to another device',
            details: `
                Moves what plays to another device, by name or id, and keeps it playing or paused.
            `,
            examples: [['To the kitchen', `${prefix} transfer Kitchen`]],
        });

        device = Option.String({ name: 'device' });

        override async run() {
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            const device = findSpotifyDevice(await spotifyDevicesList(api), this.device);
            await runSpotifyPlayerAction(api, {
                action: { type: 'transfer', deviceId: device.id },
                device: undefined,
                prefix,
            });
            this.context.stdout.write(`Playback is on ${device.name}.\n`);
        }
    };
}
