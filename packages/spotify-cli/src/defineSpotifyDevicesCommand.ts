import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import { spotifyDevicesList } from './operations/spotifyDevicesList.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> devices`: the Spotify Connect devices playback can go to.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyDevicesCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyDevicesCommand extends Command {
        static override paths = [[...prefix.split(' '), 'devices']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'List the devices that can play',
            details: `
                Prints every Spotify Connect device seen right now, one tab-separated line each: id, name,
                type, active or idle, and the volume in percent. A speaker asleep or an app not opened
                lately is missing.
            `,
            examples: [['What can play', `${prefix} devices`]],
        });

        override async run() {
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            for (const device of await spotifyDevicesList(api)) {
                this.context.stdout.write(
                    formatTsvLine([
                        device.id,
                        device.name,
                        device.type,
                        device.active ? 'active' : 'idle',
                        device.volume ?? '',
                    ]),
                );
            }
        }
    };
}
