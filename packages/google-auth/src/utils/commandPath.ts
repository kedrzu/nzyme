/**
 * The clipanion path of a command: the words of `prefix` (space-separated, may be empty) followed by
 * `words`. An empty prefix puts the command at the root.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function commandPath(prefix: string, ...words: string[]) {
    return [...prefix.split(' ').filter(word => word !== ''), ...words];
}
