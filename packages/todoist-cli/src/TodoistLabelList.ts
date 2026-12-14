import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistLabel, TodoistPage, TodoistPageParams } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** `GET /api/v1/labels`: one page of the account's personal labels. */
export const TodoistLabelList = defineEndpoint<TodoistPageParams, TodoistPage<TodoistLabel>>({
    request: params => ({ url: '/api/v1/labels', query: { cursor: params.cursor, limit: params.limit } }),
    response: response => readTodoistPage<TodoistLabel>(response, 'results'),
});
