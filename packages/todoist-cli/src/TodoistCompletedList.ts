import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams, TodoistTask } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistCompletedList}. */
export interface TodoistCompletedListParams extends TodoistPageParams {
    /** ISO 8601 date-time, inclusive. */
    since: string;
    /** ISO 8601 date-time, exclusive; at most 3 months after `since`, the API's limit. */
    until: string;
    projectId?: string;
}

/**
 * `GET /api/v1/tasks/completed/by_completion_date`: one page of tasks completed in a window. Unlike
 * every other list, the items are under `items`.
 */
export const TodoistCompletedList = defineEndpoint<TodoistCompletedListParams, TodoistPage<TodoistTask>>({
    request: params => ({
        url: '/api/v1/tasks/completed/by_completion_date',
        query: {
            since: params.since,
            until: params.until,
            project_id: params.projectId,
            cursor: params.cursor,
            limit: params.limit,
        },
    }),
    response: response => readTodoistPage<TodoistTask>(response, 'items'),
});
