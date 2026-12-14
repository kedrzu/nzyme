import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** `GET /api/v1/labels/shared`: one page of the names of the shared labels on active tasks. */
export const TodoistSharedLabelList = defineEndpoint<TodoistPageParams, TodoistPage<string>>({
    request: params => ({ url: '/api/v1/labels/shared', query: { cursor: params.cursor, limit: params.limit } }),
    response: response => readTodoistPage<string>(response, 'results'),
});
