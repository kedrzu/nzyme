import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams, TodoistTask } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistTaskFilter}. */
export interface TodoistTaskFilterParams extends TodoistPageParams {
    /** A Todoist filter query, as typed in the app: `today | overdue`, `#Work & p1`. */
    query: string;
}

/** `GET /api/v1/tasks/filter`: one page of active tasks matching a filter query. */
export const TodoistTaskFilter = defineEndpoint<TodoistTaskFilterParams, TodoistPage<TodoistTask>>({
    request: params => ({
        url: '/api/v1/tasks/filter',
        query: { query: params.query, cursor: params.cursor, limit: params.limit },
    }),
    response: response => readTodoistPage<TodoistTask>(response, 'results'),
});
