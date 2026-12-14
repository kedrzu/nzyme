import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

/** Params of {@link TodoistTaskClose}. */
export interface TodoistTaskCloseParams {
    /** A validated id (`parseTodoistId`): it goes into the path. */
    id: string;
}

/**
 * `POST /api/v1/tasks/{id}/close`: completes a task, 204. A recurring task is not completed but moved
 * to its next date; closing a task that is already closed is a 204 too.
 */
export const TodoistTaskClose = defineEndpoint<TodoistTaskCloseParams>({
    request: params => ({ url: `/api/v1/tasks/${params.id}/close`, method: 'POST' }),
});
