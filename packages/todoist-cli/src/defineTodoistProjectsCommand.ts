import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistProjectList } from './TodoistProjectList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';

/**
 * Defines `<prefix> projects`: active projects as `id  name  parent_id`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistProjectsCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistProjectsCommand extends Command {
        static override paths = [[...prefix.split(' '), 'projects']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'List active projects, to resolve --project',
            details: 'One tab-separated line per project: id, name, parent project id (`-` for a top-level one).',
            examples: [['List projects', `${prefix} projects`]],
        });

        override async run() {
            const client = this.container.resolve(params.client);
            for (const project of await fetchAllTodoistPages(client, TodoistProjectList, {})) {
                this.context.stdout.write(formatTsvLine([project.id, project.name, project.parent_id ?? '-']));
            }
        }
    };
}
