import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistTaskMove } from './TodoistTaskMove.js';
import { formatTodoistTaskLine } from './utils/formatTodoistTask.js';
import { parseTodoistId } from './utils/parseTodoistId.js';

/**
 * Defines `<prefix> task move <id> (--project | --section | --parent)`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskMoveCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskMoveCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'move']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Move a task to another project, section or parent task',
            details: 'Give exactly one destination, as the API requires. Prints the task line.',
            examples: [['Move to a section', `${prefix} task move <task-id> --section <section-id>`]],
        });

        id = Option.String({ name: 'id' });
        project = Option.String('--project', { description: 'Project id' });
        section = Option.String('--section', { description: 'Section id' });
        parent = Option.String('--parent', { description: 'Parent task id' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            if ([this.project, this.section, this.parent].filter(value => value != null).length !== 1) {
                throw new UsageError('Give exactly one of --project, --section and --parent.');
            }

            const client = this.container.resolve(params.client);
            const task = await client(TodoistTaskMove, {
                id,
                projectId: this.project,
                sectionId: this.section,
                parentId: this.parent,
            });
            this.context.stdout.write(formatTodoistTaskLine(task));
        }
    };
}
