import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

/** Params of {@link TodoistTaskReopen}. */
export interface TodoistTaskReopenParams {
    /** A validated id (`parseTodoistId`): it goes into the path. */
    id: string;
}

/** `POST /api/v1/tasks/{id}/reopen`: reopens a completed task, 204. */
export const TodoistTaskReopen = defineEndpoint<TodoistTaskReopenParams>({
    request: params => ({ url: `/api/v1/tasks/${params.id}/reopen`, method: 'POST' }),
});
