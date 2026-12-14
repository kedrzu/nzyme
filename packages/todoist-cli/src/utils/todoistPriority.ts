/**
 * Priority as the Todoist app shows it: `p1` is the most urgent. The API counts the other way round
 * (4 is the most urgent), so `pN` is API `5 - N`.
 */
import { UsageError } from '@nzyme/cli-core';

/**
 * `p1`–`p4` as the API's priority; a `UsageError` for anything else.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function parseTodoistPriority(value: string): number {
    const match = /^p([1-4])$/.exec(value);
    if (!match) {
        throw new UsageError(`--priority must be p1, p2, p3 or p4 (p1 is the most urgent), got ${value}.`);
    }

    return 5 - Number(match[1]);
}

/**
 * The API's priority as `p1`–`p4`.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatTodoistPriority(priority: number): string {
    return `p${5 - priority}`;
}
