import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistComment, TodoistPage, TodoistPageParams } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistCommentList}. */
export interface TodoistCommentListParams extends TodoistPageParams {
    taskId: string;
}

/** `GET /api/v1/comments`: one page of a task's comments, oldest first. */
export const TodoistCommentList = defineEndpoint<TodoistCommentListParams, TodoistPage<TodoistComment>>({
    request: params => ({
        url: '/api/v1/comments',
        query: { task_id: params.taskId, cursor: params.cursor, limit: params.limit },
    }),
    response: response => readTodoistPage<TodoistComment>(response, 'results'),
});
