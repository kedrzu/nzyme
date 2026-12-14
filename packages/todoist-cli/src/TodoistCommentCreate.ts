import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { jsonRequest } from '@nzyme/fetch-utils/jsonRequest.js';
import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistComment } from './TodoistTypes.js';

/** Params of {@link TodoistCommentCreate}. */
export interface TodoistCommentCreateParams {
    taskId: string;
    content: string;
}

/** `POST /api/v1/comments`: comments on a task. */
export const TodoistCommentCreate = defineEndpoint<TodoistCommentCreateParams, TodoistComment>({
    request: params =>
        jsonRequest({
            url: '/api/v1/comments',
            method: 'POST',
            body: { task_id: params.taskId, content: params.content },
        }),
    response: response => jsonResponse<TodoistComment>(response),
});
