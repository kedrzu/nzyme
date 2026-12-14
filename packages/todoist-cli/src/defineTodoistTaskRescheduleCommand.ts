import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { TodoistTaskUpdate } from './TodoistTaskUpdate.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistDue } from './utils/parseTodoistDue.js';
import { parseTodoistId } from './utils/parseTodoistId.js';

/**
 * Defines `<prefix> task reschedule <id> (--date | --due)`. `--date` on a recurring task resends the
 * current schedule with the new date: the API drops the recurrence when a date comes alone.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskRescheduleCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskRescheduleCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'reschedule']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: "Change a task's due date or schedule",
            details: `
                --date (YYYY-MM-DD or an RFC 3339 date-time) moves this occurrence and keeps a recurring
                task's schedule. --due sets the schedule as written, in natural language: \`every monday\`,
                \`next friday\`, or \`no date\` to clear it. Give exactly one. Prints the task's line.
            `,
            examples: [
                ['Move to a date, keeping the recurrence', `${prefix} task reschedule <task-id> --date 2026-12-20`],
                ['Make it weekly', `${prefix} task reschedule <task-id> --due 'every monday'`],
            ],
        });

        id = Option.String({ name: 'id' });
        date = Option.String('--date', { description: 'YYYY-MM-DD or an RFC 3339 date-time' });
        due = Option.String('--due', { description: 'The schedule in natural language' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            if ((this.date == null) === (this.due == null)) {
                throw new UsageError('Give exactly one of --date and --due.');
            }

            const date = this.date == null ? undefined : parseTodoistDue(this.date);
            const client = this.container.resolve(params.client);

            let task;
            if (date) {
                const { due } = await client(TodoistTaskGet, { id });
                const schedule = due?.is_recurring ? { dueString: due.string, dueLang: due.lang } : {};
                task = await client(TodoistTaskUpdate, { id, ...schedule, ...date });
            } else {
                task = await client(TodoistTaskUpdate, { id, dueString: this.due });
            }

            this.context.stdout.write(formatTodoistTaskLine(task));
        }
    };
}
