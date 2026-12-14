const TITLE_LENGTH = 100;

/**
 * A first line or subject shortened to a ledger item's title, 100 characters at most: for a short chat message, the
 * whole message.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function shortenTitle(text: string): string {
    return text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH - 1)}…` : text;
}
