import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import { SPOTIFY_SAVE_LIMIT, spotifyLibrarySave } from './operations/spotifyLibrarySave.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { parseSpotifySaveableUri } from './utils/parseSpotifySaveableUri.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> save <uri...>`: saves tracks and albums to the library.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifySaveCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifySaveCommand extends Command {
        static override paths = [[...prefix.split(' '), 'save']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Save tracks or albums to the library',
            details: `
                Saves up to ${SPOTIFY_SAVE_LIMIT} tracks or albums, given as URIs or open.spotify.com links, to
                the account's library (a saved track is a liked song). It only adds.
            `,
            examples: [['Like a track', `${prefix} save spotify:track:4iV5W9uYEdYUVa79Axb7Rh`]],
        });

        uris = Option.Rest({ name: 'uri', required: 1 });

        override async run() {
            if (this.uris.length > SPOTIFY_SAVE_LIMIT) {
                throw new UsageError(
                    `Spotify takes at most ${SPOTIFY_SAVE_LIMIT} items per save, got ${this.uris.length}.`,
                );
            }

            const uris = this.uris.map(parseSpotifySaveableUri);
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            await spotifyLibrarySave(api, { uris });
            this.context.stdout.write(`Saved ${uris.length} items to the library.\n`);
        }
    };
}
