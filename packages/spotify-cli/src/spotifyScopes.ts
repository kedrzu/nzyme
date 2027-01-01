/**
 * Every scope `auth` requests, and no other: reading the taste profile, the library, the playlists and
 * the player, building and editing playlists, saving to the library and controlling playback. A sign-in
 * missing any of them is refused. Some of them would also let a caller remove things; the commands keep
 * from that in code (`noForbiddenSpotifyCalls.test.ts`).
 */
export const SPOTIFY_SCOPES = [
    'user-top-read',
    'user-read-recently-played',
    'user-library-read',
    'user-library-modify',
    'user-follow-read',
    'playlist-read-private',
    'playlist-read-collaborative',
    'playlist-modify-private',
    'playlist-modify-public',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-read-currently-playing',
] as const;
