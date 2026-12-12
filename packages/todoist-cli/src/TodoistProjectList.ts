import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams, TodoistProject } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** `GET /api/v1/projects`: one page of active projects. */
export const TodoistProjectList = defineEndpoint<TodoistPageParams, TodoistPage<TodoistProject>>({
    request: params => ({ url: '/api/v1/projects', query: { cursor: params.cursor, limit: params.limit } }),
    response: response => readTodoistPage<TodoistProject>(response, 'results'),
});
