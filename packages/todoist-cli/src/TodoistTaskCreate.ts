import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { jsonRequest } from '@nzyme/fetch-utils/jsonRequest.js';
import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistTask } from './TodoistTypes.js';

/** Params of {@link TodoistTaskCreate}. Never an assignee or a deadline. */
export interface TodoistTaskCreateParams {
    content: string;
    description?: string;
    projectId?: string;
    sectionId?: string;
    parentId?: string;
    labels?: string[];
    /** The API's value: 4 is the most urgent. */
    priority?: number;
    /** The schedule in natural language, may recur: `every monday`, `tomorrow 9:00`. */
    dueString?: string;
    /** `YYYY-MM-DD`. */
    dueDate?: string;
    /** RFC 3339. */
    dueDatetime?: string;
}

/** `POST /api/v1/tasks`: creates a task. */
export const TodoistTaskCreate = defineEndpoint<TodoistTaskCreateParams, TodoistTask>({
    request: params =>
        jsonRequest({
            url: '/api/v1/tasks',
            method: 'POST',
            body: {
                content: params.content,
                description: params.description,
                project_id: params.projectId,
                section_id: params.sectionId,
                parent_id: params.parentId,
                labels: params.labels,
                priority: params.priority,
                due_string: params.dueString,
                due_date: params.dueDate,
                due_datetime: params.dueDatetime,
            },
        }),
    response: response => jsonResponse<TodoistTask>(response),
});
