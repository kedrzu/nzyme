/**
 * The description with the mark of the playlists this CLI created at its end, once.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function markSpotifyDescription(description: string | undefined, mark: string): string {
    if (!description) {
        return mark;
    }

    return description.includes(mark) ? description : `${description} ${mark}`;
}
