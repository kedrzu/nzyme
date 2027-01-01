import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { runSpotifyPlayerAction } from './utils/runSpotifyPlayerAction.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> volume <percent>`: sets the volume of a device.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyVolumeCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyVolumeCommand extends Command {
        static override paths = [[...prefix.split(' '), 'volume']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Set the volume',
            details: `
                Sets the volume of the active or the given device, 0 to 100. Some speakers refuse it.
            `,
            examples: [['Quieter', `${prefix} volume 30`]],
        });

        percent = Option.String({ name: 'percent' });
        device = Option.String('--device', { description: 'The device, by name or id; the active one by default' });

        override async run() {
            const percent = Number(this.percent);
            if (!/^\d+$/.test(this.percent) || percent > 100) {
                throw new UsageError(`The volume must be a whole number from 0 to 100, got ${this.percent}.`);
            }

            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            await runSpotifyPlayerAction(api, { action: { type: 'volume', percent }, device: this.device, prefix });
            this.context.stdout.write(`Volume ${percent}%.\n`);
        }
    };
}
