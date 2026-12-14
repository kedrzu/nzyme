/**
 * Collapses each run of blank lines into one, so no more than two line breaks follow each other.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function collapseBlankLines(text: string): string {
    return text.replace(/\n{3,}/g, '\n\n');
}
