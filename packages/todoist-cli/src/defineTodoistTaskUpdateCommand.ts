import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { TodoistTaskUpdate } from './TodoistTaskUpdate.js';
import { assertTodoistLabelsExist } from './utils/assertTodoistLabelsExist.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistId } from './utils/parseTodoistId.js';
import { parseTodoistPriority } from './utils/todoistPriority.js';

/**
 * Defines `<prefix> task update <id> […]`: edits a task's content, description, priority and labels.
 * It has no due option: rescheduling is `task reschedule`, which keeps a recurrence.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskUpdateCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskUpdateCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'update']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: "Edit a task's content, description, priority or labels",
            details: `
                Only the fields given change. Labels are added and removed one by one against the task's
                current labels, so labels set by hand are never dropped. An --add-label must already exist:
                an unknown name is refused before anything is written. The due date is not touched; use
                \`${prefix} task reschedule\`. Prints the task's line.
            `,
            examples: [
                ['Raise the priority', `${prefix} task update <task-id> --priority p1`],
                ['Swap a label', `${prefix} task update <task-id> --add-label waiting --remove-label next`],
            ],
        });

        id = Option.String({ name: 'id' });
        content = Option.String('--content', { description: 'The new content' });
        description = Option.String('--description', { description: 'The new description' });
        priority = Option.String('--priority', { description: 'p1 (most urgent) to p4' });
        addLabels = Option.Array('--add-label', [], { description: 'An existing label to add; repeatable' });
        removeLabels = Option.Array('--remove-label', [], { description: 'A label to remove; repeatable' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            const priority = this.priority == null ? undefined : parseTodoistPriority(this.priority);
            const both = this.addLabels.find(label => this.removeLabels.includes(label));
            if (both != null) {
                throw new UsageError(`Label ${both} is both in --add-label and --remove-label.`);
            }

            const changesLabels = this.addLabels.length > 0 || this.removeLabels.length > 0;
            if (this.content == null && this.description == null && priority == null && !changesLabels) {
                throw new UsageError(
                    'Nothing to update: give --content, --description, --priority, --add-label or --remove-label.',
                );
            }

            const client = this.container.resolve(params.client);
            await assertTodoistLabelsExist(client, this.addLabels);
            let labels: string[] | undefined;
            if (changesLabels) {
                const current = await client(TodoistTaskGet, { id });
                labels = [
                    ...current.labels.filter(label => !this.removeLabels.includes(label)),
                    ...this.addLabels.filter(label => !current.labels.includes(label)),
                ];
            }

            const task = await client(TodoistTaskUpdate, {
                id,
                content: this.content,
                description: this.description,
                priority,
                labels,
            });
            this.context.stdout.write(formatTodoistTaskLine(task));
        }
    };
}
