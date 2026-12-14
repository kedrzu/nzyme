import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistCommentCreate } from './TodoistCommentCreate.js';
import { parseTodoistId } from './utils/parseTodoistId.js';

/**
 * Defines `<prefix> comment add <task-id> <text>`: comments on a task, with the configured footer.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistCommentAddCommand(params: TodoistCommandParams): CommandClass {
    const { prefix, commentFooter } = params;

    return class TodoistCommentAddCommand extends Command {
        static override paths = [[...prefix.split(' '), 'comment', 'add']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Comment on a task',
            details: `Prints \`<comment id>  <task id>\`.${commentFooter ? ' The configured footer is appended after a blank line.' : ''}`,
            examples: [['Comment on a task', `${prefix} comment add <task-id> 'Waiting for the invoice'`]],
        });

        taskId = Option.String({ name: 'task-id' });
        text = Option.String({ name: 'text' });

        override async run() {
            const taskId = parseTodoistId(this.taskId, 'The task id');
            const content = commentFooter ? `${this.text}\n\n${commentFooter}` : this.text;
            const client = this.container.resolve(params.client);

            const comment = await client(TodoistCommentCreate, { taskId, content });
            this.context.stdout.write(formatTsvLine([comment.id, taskId]));
        }
    };
}
