/**
 * The first line of a text that is not blank, trimmed; empty when there is none.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function firstLine(text: string): string {
    return (
        text
            .split('\n')
            .find(line => line.trim() !== '')
            ?.trim() ?? ''
    );
}
