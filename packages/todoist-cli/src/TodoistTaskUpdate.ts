import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import { jsonRequest } from '@nzyme/fetch-utils/jsonRequest.js';
import { jsonResponse } from '@nzyme/fetch-utils/jsonResponse.js';

import type { TodoistTask } from './TodoistTypes.js';

/** Params of {@link TodoistTaskUpdate}; a field left out is not changed. */
export interface TodoistTaskUpdateParams {
    /** A validated id (`parseTodoistId`): it goes into the path. */
    id: string;
    content?: string;
    description?: string;
    /** Replaces the whole set. */
    labels?: string[];
    /** The API's value: 4 is the most urgent. */
    priority?: number;
    /**
     * The schedule in natural language. Sent alone it replaces the schedule; sent with `dueDate` or
     * `dueDatetime` (and `dueLang`) it keeps a recurrence while moving the date. A date sent without it
     * silently drops the recurrence.
     */
    dueString?: string;
    dueLang?: string;
    /** `YYYY-MM-DD`. */
    dueDate?: string;
    /** RFC 3339. */
    dueDatetime?: string;
}

/** `POST /api/v1/tasks/{id}`: updates a task. */
export const TodoistTaskUpdate = defineEndpoint<TodoistTaskUpdateParams, TodoistTask>({
    request: ({ id, ...params }) =>
        jsonRequest({
            url: `/api/v1/tasks/${id}`,
            method: 'POST',
            body: {
                content: params.content,
                description: params.description,
                labels: params.labels,
                priority: params.priority,
                due_string: params.dueString,
                due_lang: params.dueLang,
                due_date: params.dueDate,
                due_datetime: params.dueDatetime,
            },
        }),
    response: response => jsonResponse<TodoistTask>(response),
});
