import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import { spotifyPlaylistDescriptionRead } from './operations/spotifyPlaylistDescriptionRead.js';
import { spotifyPlaylistEdit } from './operations/spotifyPlaylistEdit.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { markSpotifyDescription } from './utils/markSpotifyDescription.js';
import { parseSpotifyId } from './utils/parseSpotifyId.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> playlist edit <playlist>`: a new name, description or visibility.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyPlaylistEditCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyPlaylistEditCommand extends Command {
        static override paths = [[...prefix.split(' '), 'playlist', 'edit']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Rename a playlist or change its description',
            details: `
                Changes the name, the description or the visibility of one of the account's own playlists.
                What is not given stays, and so do the items.
            `,
            examples: [['Rename', `${prefix} playlist edit 37i9dQZF1DXcBWIGoYBM5M --name "Late evening"`]],
        });

        playlist = Option.String({ name: 'playlist' });
        name = Option.String('--name', { description: 'The new name' });
        description = Option.String('--description', { description: 'The new description' });
        public = Option.Boolean('--public', { description: 'Show the playlist on the profile, or --no-public' });

        override async run() {
            const playlist = parseSpotifyId(this.playlist, 'playlist');
            if (this.name === undefined && this.description === undefined && this.public === undefined) {
                throw new UsageError('Nothing to change: pass --name, --description, --public or --no-public.');
            }

            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            let { description } = this;
            const mark = params.playlistMark;
            // A new description must not drop the mark, or the playlist would stop counting as created here.
            if (description !== undefined && mark) {
                const current = await spotifyPlaylistDescriptionRead(api, { playlist });
                if (current?.includes(mark)) {
                    description = markSpotifyDescription(description, mark);
                }
            }

            if (!(await spotifyPlaylistEdit(api, { playlist, name: this.name, description, public: this.public }))) {
                throw new UsageError('Spotify only lets you edit your own playlists, and this is not one.');
            }

            this.context.stdout.write(`Edited spotify:playlist:${playlist}.\n`);
        }
    };
}
