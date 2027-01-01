import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import { spotifyPlaylistDescriptionRead } from './operations/spotifyPlaylistDescriptionRead.js';
import { SPOTIFY_REMOVE_LIMIT, spotifyPlaylistItemsRemove } from './operations/spotifyPlaylistItemsRemove.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { parseSpotifyId } from './utils/parseSpotifyId.js';
import { parseSpotifyPlayableUri } from './utils/parseSpotifyPlayableUri.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> playlist remove <playlist> <uri...>`: takes items out, by default only where this CLI created the playlist.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyPlaylistRemoveCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyPlaylistRemoveCommand extends Command {
        static override paths = [[...prefix.split(' '), 'playlist', 'remove']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Take tracks out of a playlist',
            details: `
                Takes up to ${SPOTIFY_REMOVE_LIMIT} tracks or episodes out of a playlist, every occurrence of
                each. Only in a playlist \`playlist create\` made; for any other, \`--any-playlist\` says its
                owner asked for it. The playlist itself is never deleted.
            `,
            examples: [
                [
                    'Drop a track',
                    `${prefix} playlist remove 37i9dQZF1DXcBWIGoYBM5M spotify:track:4iV5W9uYEdYUVa79Axb7Rh`,
                ],
            ],
        });

        playlist = Option.String({ name: 'playlist' });
        uris = Option.Rest({ name: 'uri', required: 1 });
        anyPlaylist = Option.Boolean('--any-playlist', false, {
            description: 'Also in a playlist this CLI did not create: only when its owner asked',
        });

        override async run() {
            const playlist = parseSpotifyId(this.playlist, 'playlist');
            if (this.uris.length > SPOTIFY_REMOVE_LIMIT) {
                throw new UsageError(
                    `Spotify takes at most ${SPOTIFY_REMOVE_LIMIT} items per removal, got ${this.uris.length}.`,
                );
            }

            const uris = this.uris.map(parseSpotifyPlayableUri);
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            if (!this.anyPlaylist) {
                const mark = params.playlistMark;
                const description = await spotifyPlaylistDescriptionRead(api, { playlist });
                if (!mark || !description?.includes(mark)) {
                    throw new UsageError(
                        'This playlist was not created here. Pass --any-playlist only if its owner asked for the removal.',
                    );
                }
            }

            if (!(await spotifyPlaylistItemsRemove(api, { playlist, uris }))) {
                throw new UsageError(
                    'Spotify only lets you change your own and collaborative playlists, and this is neither.',
                );
            }

            // Spotify does not say which of them were there.
            this.context.stdout.write(`No longer in spotify:playlist:${playlist}: ${uris.join(' ')}\n`);
        }
    };
}
