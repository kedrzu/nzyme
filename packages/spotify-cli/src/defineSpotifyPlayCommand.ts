import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { parseSpotifyPlayTarget } from './utils/parseSpotifyPlayTarget.js';
import { runSpotifyPlayerAction } from './utils/runSpotifyPlayerAction.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> play [uri...]`: starts an album, artist, playlist or tracks, or resumes.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyPlayCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyPlayCommand extends Command {
        static override paths = [[...prefix.split(' '), 'play']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Start or resume playback',
            details: `
                With no argument resumes what was playing. One album, artist or playlist plays as a whole;
                tracks and episodes play in the order given. Takes URIs or open.spotify.com links. It
                replaces what plays now; \`queue add\` does not. Needs Spotify Premium.
            `,
            examples: [
                ['Resume', `${prefix} play`],
                ['A playlist on a speaker', `${prefix} play spotify:playlist:37i9dQZF1DXcBWIGoYBM5M --device Kitchen`],
            ],
        });

        uris = Option.Rest({ name: 'uri' });
        device = Option.String('--device', { description: 'The device, by name or id; the active one by default' });

        override async run() {
            const action = parseSpotifyPlayTarget(this.uris);
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            await runSpotifyPlayerAction(api, { action, device: this.device, prefix });
            this.context.stdout.write('Playing.\n');
        }
    };
}
