import { UsageError } from '@nzyme/cli-core';

/**
 * The text of a comment or an update, trimmed; throws a `UsageError` when nothing is left.
 * @__NO_SIDE_EFFECTS__
 */
export function requireText(text: string): string {
    const trimmed = text.trim();
    if (trimmed === '') {
        throw new UsageError('The text is empty: pass it as the last argument or on stdin.');
    }
    return trimmed;
}
