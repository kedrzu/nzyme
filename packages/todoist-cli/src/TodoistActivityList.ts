import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';

import type { TodoistActivityEvent, TodoistPage, TodoistPageParams } from './TodoistTypes.js';
import { readTodoistPage } from './utils/readTodoistPage.js';

/** Params of {@link TodoistActivityList}. */
export interface TodoistActivityListParams extends TodoistPageParams {
    /** Only the events of this task and of its comments. */
    taskId?: string;
    /** `added`, `updated`, `completed`, …; `!type` excludes one. */
    eventType?: string;
    /** ISO 8601 date-time, inclusive. */
    dateFrom?: string;
    /** ISO 8601 date-time, exclusive. */
    dateTo?: string;
}

/**
 * `GET /api/v1/activities`: one page of the activity log, newest first. Comment entries carry their
 * content (`annotate_notes`). The free plan keeps about a week; older ranges are an error.
 */
export const TodoistActivityList = defineEndpoint<TodoistActivityListParams, TodoistPage<TodoistActivityEvent>>({
    request: params => ({
        url: '/api/v1/activities',
        query: {
            // `parent_item_id` alone returns only the task's comments (probed 2026-12-11, against the
            // spec's description); `include_parent_object` adds the task's own events.
            parent_item_id: params.taskId,
            include_parent_object: params.taskId == null ? undefined : true,
            event_type: params.eventType,
            date_from: params.dateFrom,
            date_to: params.dateTo,
            annotate_notes: true,
            cursor: params.cursor,
            limit: params.limit,
        },
    }),
    response: response => readTodoistPage<TodoistActivityEvent>(response, 'results'),
});
