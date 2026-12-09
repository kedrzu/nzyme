/**
 * Joins command-line words with single spaces, dropping empty ones: an empty command prefix leaves no
 * double space in a help text or a hint. Start with `$0` in a clipanion example, which it replaces with
 * the binary name.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function commandLine(...words: string[]) {
    return words.filter(word => word !== '').join(' ');
}
