import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { runSpotifyPlayerAction } from './utils/runSpotifyPlayerAction.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/** The player buttons that take nothing but a device. */
export type SpotifyTransport = 'pause' | 'next' | 'previous';

const DESCRIPTIONS = {
    pause: { description: 'Pause playback', done: 'Paused.' },
    next: { description: 'Skip to the next track', done: 'Skipped to the next track.' },
    previous: { description: 'Go back to the previous track', done: 'Went back to the previous track.' },
} as const;

/**
 * Defines `<prefix> pause`, `<prefix> next` or `<prefix> previous`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyTransportCommand(params: SpotifyCommandParams, transport: SpotifyTransport): CommandClass {
    const { prefix } = params;
    const { description, done } = DESCRIPTIONS[transport];

    return class SpotifyTransportCommand extends Command {
        static override paths = [[...prefix.split(' '), transport]];
        static override usage = Command.Usage({
            category: 'Spotify',
            description,
            details: 'Acts on the active or the given device. Needs Spotify Premium.',
            examples: [[description, `${prefix} ${transport}`]],
        });

        device = Option.String('--device', { description: 'The device, by name or id; the active one by default' });

        override async run() {
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            await runSpotifyPlayerAction(api, { action: { type: transport }, device: this.device, prefix });
            this.context.stdout.write(`${done}\n`);
        }
    };
}
