import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { TodoistTaskReopen } from './TodoistTaskReopen.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistId } from './utils/parseTodoistId.js';

/**
 * Defines `<prefix> task reopen <id>`: reopens a completed task and prints its line.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskReopenCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskReopenCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'reopen']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Reopen a completed task',
            details: 'Prints the task line, as `tasks` does.',
            examples: [['Reopen a task', `${prefix} task reopen <task-id>`]],
        });

        id = Option.String({ name: 'id' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            const client = this.container.resolve(params.client);

            await client(TodoistTaskReopen, { id });
            this.context.stdout.write(formatTodoistTaskLine(await client(TodoistTaskGet, { id })));
        }
    };
}
