import { UsageError } from '@nzyme/cli-core';

/**
 * A Todoist id given on the command line; a `UsageError` unless it is letters, digits, `-` and `_` only.
 * Ids go into request paths, so this is what keeps `x/../../labels/shared/remove` from turning a
 * command's fixed endpoint into another one.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseTodoistId(value: string, name: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) {
        throw new UsageError(`${name} must be a Todoist id (letters, digits, - and _), got ${value}.`);
    }

    return value;
}
