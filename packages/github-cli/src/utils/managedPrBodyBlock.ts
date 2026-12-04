/**
 * Where a managed block sits in a PR description: the index of its start marker and of its end marker.
 */
export interface ManagedBlockPosition {
    start: number;
    end: number;
}

/** The description to search and the markers that delimit the managed block. */
export interface LocateManagedBlockParams {
    body: string;
    startMarker: string;
    endMarker: string;
}

/**
 * Find a managed block — text the CLI owns between an HTML-comment start and end marker — in a PR
 * description.
 * @util
 *
 * @returns its position, or `null` when neither marker is present.
 * @throws when the markers are not exactly one start followed by one end: rewriting a span between
 * mismatched markers could swallow human-written text.
 * @__NO_SIDE_EFFECTS__
 */
export function locateManagedBlock({
    body,
    startMarker,
    endMarker,
}: LocateManagedBlockParams): ManagedBlockPosition | null {
    const start = body.indexOf(startMarker);
    const end = body.indexOf(endMarker);

    if (start === -1 && end === -1) {
        return null;
    }

    const markersMalformed =
        start === -1 ||
        end === -1 ||
        end < start ||
        body.lastIndexOf(startMarker) !== start ||
        body.lastIndexOf(endMarker) !== end;
    if (markersMalformed) {
        throw new Error(`Malformed PR description block: ${startMarker} and ${endMarker} must appear once, in order`);
    }

    return { start, end };
}

/**
 * Append a managed block to a PR description, separated from what is already there by one blank line.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function appendManagedBlock(body: string, block: string): string {
    if (body === '') {
        return block;
    }

    const separator = body.endsWith('\n\n') ? '' : body.endsWith('\n') ? '\n' : '\n\n';
    return `${body}${separator}${block}`;
}
