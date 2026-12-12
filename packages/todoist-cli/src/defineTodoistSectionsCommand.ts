import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistSectionList } from './TodoistSectionList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';

/**
 * Defines `<prefix> sections [--project]`: active sections as `id  project_id  name`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistSectionsCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistSectionsCommand extends Command {
        static override paths = [[...prefix.split(' '), 'sections']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'List active sections, to resolve --section',
            details: 'One tab-separated line per section: id, project id, name.',
            examples: [['Sections of one project', `${prefix} sections --project <project-id>`]],
        });

        project = Option.String('--project', { description: 'Only this project id' });

        override async run() {
            const client = this.container.resolve(params.client);
            for (const section of await fetchAllTodoistPages(client, TodoistSectionList, { projectId: this.project })) {
                this.context.stdout.write(formatTsvLine([section.id, section.project_id, section.name]));
            }
        }
    };
}
