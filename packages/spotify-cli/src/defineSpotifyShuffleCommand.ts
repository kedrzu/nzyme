import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { runSpotifyPlayerAction } from './utils/runSpotifyPlayerAction.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> shuffle <on|off>`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyShuffleCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyShuffleCommand extends Command {
        static override paths = [[...prefix.split(' '), 'shuffle']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Turn shuffle on or off',
            details: `
                Turns shuffle \`on\` or \`off\` for the active or the given device.
            `,
            examples: [['In order', `${prefix} shuffle off`]],
        });

        state = Option.String({ name: 'on|off' });
        device = Option.String('--device', { description: 'The device, by name or id; the active one by default' });

        override async run() {
            const { state } = this;
            if (state !== 'on' && state !== 'off') {
                throw new UsageError(`Shuffle is on or off, got ${state}.`);
            }

            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            await runSpotifyPlayerAction(api, {
                action: { type: 'shuffle', on: state === 'on' },
                device: this.device,
                prefix,
            });
            this.context.stdout.write(`Shuffle ${state}.\n`);
        }
    };
}
