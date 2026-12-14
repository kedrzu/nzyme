import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatHeaderBlock } from '@nzyme/cli-core/utils/formatHeaderBlock.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistCommentList } from './TodoistCommentList.js';
import { TodoistTaskGet } from './TodoistTaskGet.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';
import { formatTodoistDue } from './utils/formatTodoistTask.js';
import { parseTodoistId } from './utils/parseTodoistId.js';
import { formatTodoistPriority } from './utils/todoistPriority.js';

/**
 * Defines `<prefix> task show <id>`: one task in full and its comments.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistTaskShowCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistTaskShowCommand extends Command {
        static override paths = [[...prefix.split(' '), 'task', 'show']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'Show one task in full, with its comments',
            details: `
                Prints a \`key: value\` block (status open or completed, content, priority, due with its
                schedule, project, section, parent, labels, dates), then the description in full, then
                each comment as a \`comment <id>  <posted at>\` line followed by its text in full.
            `,
            examples: [['Show a task', `${prefix} task show <task-id>`]],
        });

        id = Option.String({ name: 'id' });

        override async run() {
            const id = parseTodoistId(this.id, 'The task id');
            const client = this.container.resolve(params.client);

            const task = await client(TodoistTaskGet, { id });
            const comments = await fetchAllTodoistPages(client, TodoistCommentList, { taskId: id });

            const out = this.context.stdout;
            out.write(
                formatHeaderBlock([
                    ['id', task.id],
                    ['status', task.checked ? 'completed' : 'open'],
                    ['content', task.content],
                    ['priority', formatTodoistPriority(task.priority)],
                    ['due', formatTodoistDue(task.due)],
                    ['project', task.project_id],
                    ['section', task.section_id ?? ''],
                    ['parent', task.parent_id ?? ''],
                    ['labels', task.labels.join(', ')],
                    ['added', task.added_at ?? ''],
                    ['completed', task.completed_at ?? ''],
                ]),
            );
            if (task.description) {
                out.write(`\ndescription:\n${task.description}\n`);
            }

            for (const comment of comments) {
                out.write(`\ncomment ${comment.id}\t${comment.posted_at ?? ''}\n${comment.content}\n`);
            }
        }
    };
}
