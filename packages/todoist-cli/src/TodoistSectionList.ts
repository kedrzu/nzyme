import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistPage, TodoistPageParams, TodoistSection } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistSectionList}. */
export interface TodoistSectionListParams extends TodoistPageParams {
    projectId?: string;
}

/** `GET /api/v1/sections`: one page of active sections, of every project or of one. */
export const TodoistSectionList = defineEndpoint<TodoistSectionListParams, TodoistPage<TodoistSection>>({
    request: params => ({
        url: '/api/v1/sections',
        query: { project_id: params.projectId, cursor: params.cursor, limit: params.limit },
    }),
    response: response => readTodoistPage<TodoistSection>(response, 'results'),
});
