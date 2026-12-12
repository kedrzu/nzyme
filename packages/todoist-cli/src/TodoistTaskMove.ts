import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { jsonRequest } from '@nzyme/fetch-utils/jsonRequest.js';
import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistTask } from './TodoistTypes.js';

/** Params of {@link TodoistTaskMove}: exactly one destination, as the API requires. */
export interface TodoistTaskMoveParams {
    /** A validated id (`parseTodoistId`): it goes into the path. */
    id: string;
    projectId?: string;
    sectionId?: string;
    parentId?: string;
}

/** `POST /api/v1/tasks/{id}/move`: moves a task to another project, section or parent. */
export const TodoistTaskMove = defineEndpoint<TodoistTaskMoveParams, TodoistTask>({
    request: ({ id, ...params }) =>
        jsonRequest({
            url: `/api/v1/tasks/${id}/move`,
            method: 'POST',
            body: { project_id: params.projectId, section_id: params.sectionId, parent_id: params.parentId },
        }),
    response: response => jsonResponse<TodoistTask>(response),
});
