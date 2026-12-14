import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskClose } from './TodoistTaskClose.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { formatTodoistDue } from './utils/formatTodoistTask.js';
import { parseTodoistId } from './utils/parseTodoistId.js';

/**
 * Defines `<prefix> task close <id>`: completes a task. A recurring task is moved to its next date
 * instead, and the output says so.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskCloseCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskCloseCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'close']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Complete a task',
            details: `
                Prints \`closed <id>\`. A recurring task stays open and moves to its next date; then it
                prints \`advanced <id> <next due>\`. Closing a task that is already closed succeeds.
                Undo with \`${prefix} task reopen\`.
            `,
            examples: [['Complete a task', `${prefix} task close <task-id>`]],
        });

        id = Option.String({ name: 'id' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            const client = this.container.resolve(params.client);

            await client(TodoistTaskClose, { id });
            const task = await client(TodoistTaskGet, { id });
            this.context.stdout.write(
                task.checked ? `closed ${id}\n` : `advanced ${id} ${formatTodoistDue(task.due)}\n`,
            );
        }
    };
}
