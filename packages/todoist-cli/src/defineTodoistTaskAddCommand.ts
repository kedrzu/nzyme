import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskCreate } from './TodoistTaskCreate.js';
import { assertTodoistLabelsExist } from './utils/assertTodoistLabelsExist.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistDue } from './utils/parseTodoistDue.js';
import { parseTodoistPriority } from './utils/todoistPriority.js';

/**
 * Defines `<prefix> task add <content> […]`: creates a task and prints its line.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskAddCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskAddCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'add']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Create a task',
            details: `
                Goes to the Inbox unless --project, --section or --parent says otherwise. --due takes the
                schedule in natural language and may recur (\`every monday\`, \`tomorrow 9:00\`); --date takes
                YYYY-MM-DD or an RFC 3339 date-time; give one of them at most. A --label must already exist:
                an unknown name is refused before anything is written. Prints the new task's line,
                as \`${prefix} tasks\` does.
            `,
            examples: [
                ['A task for tomorrow', `${prefix} task add 'Call the plumber' --due tomorrow --priority p2`],
                [
                    'A weekly task with a label',
                    `${prefix} task add 'Water the plants' --due 'every monday' --label home`,
                ],
            ],
        });

        content = Option.String({ name: 'content' });
        description = Option.String('--description', { description: 'The task description' });
        project = Option.String('--project', { description: 'Project id' });
        section = Option.String('--section', { description: 'Section id' });
        parent = Option.String('--parent', { description: 'Parent task id, for a subtask' });
        labels = Option.Array('--label', [], { description: 'An existing label name; repeatable' });
        priority = Option.String('--priority', { description: 'p1 (most urgent) to p4' });
        due = Option.String('--due', { description: 'The schedule in natural language, may recur' });
        date = Option.String('--date', { description: 'YYYY-MM-DD or an RFC 3339 date-time' });

        override async run() {
            if (this.due != null && this.date != null) {
                throw new UsageError('Give --due or --date, not both.');
            }

            const priority = this.priority == null ? undefined : parseTodoistPriority(this.priority);
            const date = this.date == null ? {} : parseTodoistDue(this.date);
            const client = this.container.resolve(params.client);
            await assertTodoistLabelsExist(client, this.labels);

            const task = await client(TodoistTaskCreate, {
                content: this.content,
                description: this.description,
                projectId: this.project,
                sectionId: this.section,
                parentId: this.parent,
                labels: this.labels.length > 0 ? this.labels : undefined,
                priority,
                dueString: this.due,
                ...date,
            });
            this.context.stdout.write(formatTodoistTaskLine(task));
        }
    };
}
