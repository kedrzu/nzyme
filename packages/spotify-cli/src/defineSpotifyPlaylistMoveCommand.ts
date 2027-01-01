import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { parseCount } from '@nzyme/cli-core/utils/parseCount.js';

import { spotifyPlaylistItemsMove } from './operations/spotifyPlaylistItemsMove.js';
import type { SpotifyCommandParams } from './SpotifyCommandParams.js';
import { parseSpotifyId } from './utils/parseSpotifyId.js';
import { spotifySignInCommand } from './utils/spotifySignInCommand.js';

/**
 * Defines `<prefix> playlist move <playlist> <from> <to>`: reorders a playlist.
 * @__NO_SIDE_EFFECTS__
 */
export function defineSpotifyPlaylistMoveCommand(params: SpotifyCommandParams): CommandClass {
    const { prefix } = params;

    return class SpotifyPlaylistMoveCommand extends Command {
        static override paths = [[...prefix.split(' '), 'playlist', 'move']];
        static override usage = Command.Usage({
            category: 'Spotify',
            description: 'Move tracks within a playlist',
            details: `
                Moves the item at position \`from\` to position \`to\`, counting from 1 in the order of
                \`playlist items\`. \`--count\` moves that many consecutive items together. Nothing is removed.
            `,
            examples: [['The fifth track to the top', `${prefix} playlist move 37i9dQZF1DXcBWIGoYBM5M 5 1`]],
        });

        playlist = Option.String({ name: 'playlist' });
        from = Option.String({ name: 'from' });
        to = Option.String({ name: 'to' });
        count = Option.String('--count', '1', { description: 'How many consecutive items to move' });

        override async run() {
            const playlist = parseSpotifyId(this.playlist, 'playlist');
            const from = parseCount({ value: this.from, option: 'from' });
            const to = parseCount({ value: this.to, option: 'to' });
            const count = parseCount({ value: this.count, option: '--count' });
            const spotify = this.container.resolve(params.spotify);
            const api = await spotify.getApi({ signInCommand: spotifySignInCommand(this, prefix) });

            switch (await spotifyPlaylistItemsMove(api, { playlist, from: from - 1, to: to - 1, count })) {
                case 'done':
                    this.context.stdout.write(`Moved ${count} items from ${from} to ${to}.\n`);
                    return;
                case 'out-of-range':
                    throw new UsageError('The playlist has no such positions: count them with `playlist items`.');
                case 'refused':
                    throw new UsageError(
                        'Spotify only lets you reorder your own and collaborative playlists, and this is neither.',
                    );
            }
        }
    };
}
