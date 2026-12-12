import { Option } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { TodoistCommandParams } from './defineTodoistCommands.js';
import { TodoistActivityList } from './TodoistActivityList.js';
import { fetchAllTodoistPages } from './utils/fetchAllTodoistPages.js';
import { parseTodoistInstant } from './utils/parseTodoistDue.js';

/**
 * Defines `<prefix> activity [--task] [--event] [--since] [--until]`: the activity log, one line per event.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistActivityCommand(params: TodoistCommandParams): CommandClass {
    const { prefix } = params;

    return class TodoistActivityCommand extends Command {
        static override paths = [[...prefix.split(' '), 'activity']];
        static override usage = Command.Usage({
            category: 'Todoist',
            description: 'List the activity log: who changed what, and from which client',
            details: `
                Newest first, every page read. One tab-separated line per event: date, event type,
                \`object_type:object_id\`, initiator id, client (the User-Agent of the request that made the
                change; it tells an agent's changes from the owner's, as both use the owner's token) and the
                task's or comment's content. --task gives the task's own events and its comments'. The
                free plan keeps about a week; an older range fails with the API's error.
            `,
            examples: [
                ["One task's history", `${prefix} activity --task <task-id>`],
                ['Completions since Monday', `${prefix} activity --event completed --since 2026-12-07`],
            ],
        });

        task = Option.String('--task', { description: 'Only this task and its comments' });
        event = Option.String('--event', { description: 'added, updated, completed, uncompleted, moved, …' });
        since = Option.String('--since', { description: 'YYYY-MM-DD or an RFC 3339 date-time, inclusive' });
        until = Option.String('--until', { description: 'YYYY-MM-DD (its whole day) or an RFC 3339 date-time' });

        override async run() {
            const dateFrom = this.since == null ? undefined : parseTodoistInstant(this.since, '--since');
            const dateTo = this.until == null ? undefined : parseTodoistInstant(this.until, '--until', true);
            const client = this.container.resolve(params.client);

            const events = await fetchAllTodoistPages(client, TodoistActivityList, {
                taskId: this.task,
                eventType: this.event,
                dateFrom,
                dateTo,
            });
            for (const event of events) {
                this.context.stdout.write(
                    formatTsvLine([
                        event.event_date,
                        event.event_type,
                        `${event.object_type}:${event.object_id}`,
                        event.initiator_id ?? '-',
                        event.extra_data?.client ?? '-',
                        event.extra_data?.content ?? '',
                    ]),
                );
            }
        }
    };
}
