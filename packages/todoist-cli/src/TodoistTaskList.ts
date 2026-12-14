import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams, TodoistTask } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistTaskList}. */
export interface TodoistTaskListParams extends TodoistPageParams {
    projectId?: string;
    sectionId?: string;
    /** One label name; the API takes a single one. */
    label?: string;
}

/** `GET /api/v1/tasks`: one page of active tasks, narrowed by project, section or label. */
export const TodoistTaskList = defineEndpoint<TodoistTaskListParams, TodoistPage<TodoistTask>>({
    request: params => ({
        url: '/api/v1/tasks',
        query: {
            project_id: params.projectId,
            section_id: params.sectionId,
            label: params.label,
            cursor: params.cursor,
            limit: params.limit,
        },
    }),
    response: response => readTodoistPage<TodoistTask>(response, 'results'),
});
