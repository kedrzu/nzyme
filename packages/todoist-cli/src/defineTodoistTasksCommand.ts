import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskFilter } from './TodoistTaskFilter.js';
import { TodoistTaskList } from './TodoistTaskList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';

/**
 * Defines `<prefix> tasks [--filter] [--project] [--section] [--label]`: active tasks, one line each.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTasksCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTasksCommand extends Command {
        static override paths = [[...prefix.split(' '), 'tasks']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'List active tasks, by a filter query or by project, section and label',
            details: `
                With --filter, the tasks matching a Todoist filter query, as typed in the app; it cannot be
                combined with --project, --section or --label. Without it, all active tasks, narrowed by
                those. Every page is read. One tab-separated line per task: id, priority (p1 is the most
                urgent), due (\`-\`, the date, and the schedule in parentheses when it recurs), content, and
                \`#project /section ^parent @label…\`.
            `,
            examples: [
                ['Due today or overdue', `${prefix} tasks --filter 'today | overdue'`],
                ['One project', `${prefix} tasks --project <project-id>`],
            ],
        });

        filter = Option.String('--filter', { description: 'A Todoist filter query, e.g. "today | overdue"' });
        project = Option.String('--project', { description: 'Only this project id' });
        section = Option.String('--section', { description: 'Only this section id' });
        label = Option.String('--label', { description: 'Only tasks with this label name' });

        override async run() {
            if (this.filter != null && (this.project != null || this.section != null || this.label != null)) {
                throw new UsageError('--filter cannot be combined with --project, --section or --label.');
            }

            const client = this.container.resolve(params.client);
            const tasks =
                this.filter == null
                    ? await fetchAllTodoistPages(client, TodoistTaskList, {
                          projectId: this.project,
                          sectionId: this.section,
                          label: this.label,
                      })
                    : await fetchAllTodoistPages(client, TodoistTaskFilter, { query: this.filter });

            for (const task of tasks) {
                this.context.stdout.write(formatTodoistTaskLine(task));
            }
        }
    };
}
