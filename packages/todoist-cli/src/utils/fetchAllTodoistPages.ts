import type { Endpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import type { FetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';

import { TodoistError } from '../TodoistError.js';
import type { TodoistPage, TodoistPageParams } from '../TodoistTypes.js';

/** The most items Todoist returns on one page. */
const PAGE_LIMIT = 200;

/**
 * Every item of a Todoist list: requests pages of 200 and follows `next_cursor` until it is null, so a
 * list never stops early. A cursor that comes back a second time would loop forever, so it throws a
 * {@link TodoistError} instead of returning a partial list.
 * @util
 */
export async function fetchAllTodoistPages<TParams extends TodoistPageParams, T>(
    client: FetchClient,
    endpoint: Endpoint<TParams, TodoistPage<T>>,
    params: TParams,
): Promise<T[]> {
    const items: T[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;

    while (true) {
        const page = await client(endpoint, { ...params, cursor, limit: PAGE_LIMIT });
        items.push(...page.items);
        if (page.nextCursor == null) {
            return items;
        }

        if (seen.has(page.nextCursor)) {
            const { url, method = 'GET' } = endpoint.request(params);
            throw new TodoistError({
                method,
                path: url,
                status: 200,
                detail: 'the API returned the same page cursor twice',
            });
        }

        seen.add(page.nextCursor);
        cursor = page.nextCursor;
    }
}
