/** How a task is printed: its one-line fields and its due date. */
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { TodoistDue, TodoistTask } from '../TodoistTypes.js';
import { formatTodoistPriority } from './todoistPriority.js';

/**
 * A task as one tab-separated line: `id  p<n>  due  content  extras`. Extras are `#<project_id>`,
 * `/<section_id>`, `^<parent_id>` and `@label` each, space-separated.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatTodoistTaskLine(task: TodoistTask): string {
    const extras = [
        `#${task.project_id}`,
        task.section_id ? `/${task.section_id}` : '',
        task.parent_id ? `^${task.parent_id}` : '',
        ...task.labels.map(label => `@${label}`),
    ];

    return formatTsvLine([
        task.id,
        formatTodoistPriority(task.priority),
        formatTodoistDue(task.due),
        task.content,
        extras.filter(Boolean).join(' '),
    ]);
}

/**
 * A due date as `-` when there is none, the date otherwise, with the schedule in parentheses when it
 * recurs: `2026-12-20 (every day)`.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function formatTodoistDue(due: TodoistDue | null): string {
    if (!due) {
        return '-';
    }

    return due.is_recurring ? `${due.date} (${due.string})` : due.date;
}
