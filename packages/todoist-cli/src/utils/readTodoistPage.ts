import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistPage } from '../TodoistTypes.js';

/**
 * Reads one page of a Todoist list: the items under `key` (`results` for most lists, `items` for
 * completed tasks) and `next_cursor`.
 * @util
 */
export async function readTodoistPage<T>(response: Response, key: 'results' | 'items'): Promise<TodoistPage<T>> {
    const body = await jsonResponse<Partial<Record<typeof key, T[]>> & { next_cursor?: string | null }>(response);
    return { items: body[key] ?? [], nextCursor: body.next_cursor ?? null };
}
