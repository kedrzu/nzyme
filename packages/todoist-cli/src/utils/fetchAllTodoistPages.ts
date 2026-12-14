import type { Endpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import type { FetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';

import { TodoistError } from '../TodoistError.js';
import type { TodoistPage, TodoistPageParams } from '../TodoistTypes.js';

/** The most items Todoist returns on one page. */
const PAGE_LIMIT = 200;
/** The most pages one list may take, 20,000 items, so a cursor that never ends cannot run forever. */
const MAX_PAGES = 100;

/**
 * Every item of a Todoist list: requests pages of 200 and follows `next_cursor` until it is null, so a
 * list never stops early. A cursor that comes back a second time, or a list running past 100 pages,
 * throws a {@link TodoistError} instead of looping or returning a partial list.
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

    for (let pages = 1; ; pages++) {
        const page = await client(endpoint, { ...params, cursor, limit: PAGE_LIMIT });
        items.push(...page.items);
        if (page.nextCursor == null) {
            return items;
        }

        if (seen.has(page.nextCursor)) {
            throw listError('the API returned the same page cursor twice');
        }
        if (pages === MAX_PAGES) {
            throw listError(`the list ran past ${MAX_PAGES} pages`);
        }

        seen.add(page.nextCursor);
        cursor = page.nextCursor;
    }

    function listError(detail: string) {
        const { url, method = 'GET' } = endpoint.request(params);
        return new TodoistError({ method, path: url, status: 200, detail });
    }
}
