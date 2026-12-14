import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistTask } from './TodoistTypes.js';

/** Params of {@link TodoistTaskGet}. */
export interface TodoistTaskGetParams {
    /** A validated id (`parseTodoistId`): it goes into the path. */
    id: string;
}

/** `GET /api/v1/tasks/{id}`: one task, active or completed. */
export const TodoistTaskGet = defineEndpoint<TodoistTaskGetParams, TodoistTask>({
    request: params => ({ url: `/api/v1/tasks/${params.id}` }),
    response: response => jsonResponse<TodoistTask>(response),
});
