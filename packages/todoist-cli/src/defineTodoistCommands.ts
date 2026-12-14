import { fileURLToPath } from 'node:url';

import type { CommandClass } from '@nzyme/cli-core/Command.js';
import type { FetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';
import type { Injectable } from '@nzyme/ioc/Injectable.js';
import type { OpenApiCommandsOptions } from '@nzyme/openapi-cli/defineOpenApiCommands.js';
import { defineOpenApiGetCommand } from '@nzyme/openapi-cli/OpenApiGetCommand.js';
import { defineOpenApiSchemaCommand } from '@nzyme/openapi-cli/OpenApiSchemaCommand.js';

import type { TodoistClientOptions } from './defineTodoistClient.js';
import { defineTodoistClient, TODOIST_BASE_URL, TODOIST_USER_AGENT } from './defineTodoistClient.js';
import { defineTodoistActivityCommand } from './defineTodoistActivityCommand.js';
import { defineTodoistCommentAddCommand } from './defineTodoistCommentAddCommand.js';
import { defineTodoistCompletedCommand } from './defineTodoistCompletedCommand.js';
import { defineTodoistProjectsCommand } from './defineTodoistProjectsCommand.js';
import { defineTodoistSectionsCommand } from './defineTodoistSectionsCommand.js';
import { defineTodoistTaskAddCommand } from './defineTodoistTaskAddCommand.js';
import { defineTodoistTaskCloseCommand } from './defineTodoistTaskCloseCommand.js';
import { defineTodoistTaskMoveCommand } from './defineTodoistTaskMoveCommand.js';
import { defineTodoistTaskReopenCommand } from './defineTodoistTaskReopenCommand.js';
import { defineTodoistTaskRescheduleCommand } from './defineTodoistTaskRescheduleCommand.js';
import { defineTodoistTaskShowCommand } from './defineTodoistTaskShowCommand.js';
import { defineTodoistTasksCommand } from './defineTodoistTasksCommand.js';
import { defineTodoistTaskUpdateCommand } from './defineTodoistTaskUpdateCommand.js';

/**
 * What `get` refuses, each path with everything under it. A GET there is not just a read:
 * `/api/v1/templates/url` publishes a project as a public file that never expires, and the backups are
 * whole-account archives.
 */
const TODOIST_REFUSED_GET_PATHS = ['/api/v1/templates', '/api/v1/backups'] as const;

/** Options of {@link defineTodoistCommands}: the client's options plus the prefix and the comment footer. */
export interface TodoistCommandsOptions extends TodoistClientOptions {
    /** The command path prefix, space-separated. Default `todoist`. */
    prefix?: string;
    /** Appended to every comment after a blank line, e.g. to sign the agent's comments. */
    commentFooter?: string;
}

/** What every typed Todoist command is defined with. */
export interface TodoistCommandParams {
    /** The command path prefix, space-separated (`todoist`). */
    prefix: string;
    /** The set's `TodoistClient` from `defineTodoistClient`, created once per command set. */
    client: Injectable<FetchClient>;
    /** Appended to every comment after a blank line; nothing is appended when unset. */
    commentFooter?: string;
}

/**
 * Defines the Todoist commands: `schema` and `get` to browse the official spec and read any path but the
 * templates and backups, and named commands to list, show, add, update, reschedule, move, close and
 * reopen tasks and to comment on them. Nothing can delete or archive: there is no generic write, and every write command reaches only
 * its own fixed endpoint. Spread them into a product CLI's `execute({ commands })`.
 * @__NO_SIDE_EFFECTS__
 */
export function defineTodoistCommands(options: TodoistCommandsOptions): CommandClass[] {
    const { prefix = 'todoist', commentFooter, ...clientOptions } = options;
    const params: TodoistCommandParams = { prefix, client: defineTodoistClient(clientOptions), commentFooter };
    const openApiOptions: OpenApiCommandsOptions = {
        prefix,
        service: 'Todoist',
        baseUrl: clientOptions.baseUrl ?? TODOIST_BASE_URL,
        specPath: fileURLToPath(new URL('../openapi.json', import.meta.url)),
        authScheme: 'Bearer',
        credential: ({ container }) => container.resolve(clientOptions.apiToken),
        headers: { 'User-Agent': clientOptions.userAgent ?? TODOIST_USER_AGENT },
        refusedPaths: TODOIST_REFUSED_GET_PATHS,
    };

    return [
        defineOpenApiSchemaCommand(openApiOptions),
        defineOpenApiGetCommand(openApiOptions),
        defineTodoistTasksCommand(params),
        defineTodoistTaskShowCommand(params),
        defineTodoistCompletedCommand(params),
        defineTodoistActivityCommand(params),
        defineTodoistProjectsCommand(params),
        defineTodoistSectionsCommand(params),
        defineTodoistTaskAddCommand(params),
        defineTodoistTaskUpdateCommand(params),
        defineTodoistTaskRescheduleCommand(params),
        defineTodoistTaskMoveCommand(params),
        defineTodoistTaskCloseCommand(params),
        defineTodoistTaskReopenCommand(params),
        defineTodoistCommentAddCommand(params),
    ];
}
