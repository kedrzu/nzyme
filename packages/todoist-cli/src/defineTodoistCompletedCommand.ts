import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistCompletedList } from './TodoistCompletedList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistInstant } from './utils/parseTodoistDue.js';

/**
 * Defines `<prefix> completed --since <date> [--until] [--project]`: tasks completed in a window.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistCompletedCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistCompletedCommand extends Command {
        static override paths = [[...prefix.split(' '), 'completed']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'List tasks completed in a time window',
            details: `
                --since and --until take YYYY-MM-DD (midnight UTC; a bare --until includes its whole day)
                or an RFC 3339 date-time. --until defaults to now. The window may be at most 3 months, the
                API's limit; a longer one fails with the API's error. Every page is read. One line per
                task: completed at, then the task line of \`${prefix} tasks\`.
            `,
            examples: [['Completed this month', `${prefix} completed --since 2026-12-01`]],
        });

        since = Option.String('--since', { required: true, description: 'Start of the window, inclusive' });
        until = Option.String('--until', { description: 'End of the window, inclusive for a bare date; default now' });
        project = Option.String('--project', { description: 'Only this project id' });

        override async run() {
            const since = parseTodoistInstant(this.since, '--since');
            const until =
                this.until == null ? new Date().toISOString() : parseTodoistInstant(this.until, '--until', true);
            const client = this.container.resolve(params.client);

            const tasks = await fetchAllTodoistPages(client, TodoistCompletedList, {
                since,
                until,
                projectId: this.project,
            });
            for (const task of tasks) {
                this.context.stdout.write(`${task.completed_at ?? ''}\t${formatTodoistTaskLine(task)}`);
            }
        }
    };
}
