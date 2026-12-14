import { UsageError } from '@nzyme/cli-core';
import type { FetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';

import { TodoistLabelList } from '../TodoistLabelList.js';
import { TodoistSharedLabelList } from '../TodoistSharedLabelList.js';
import { fetchAllTodoistPages } from './fetchAllTodoistPages.js';

/**
 * Throws a `UsageError` naming every given label that is neither a personal label of the account nor a
 * shared one, before a write that sets labels: a name Todoist does not know could create a new label,
 * which nothing here can delete. Names match exactly, case included.
 * @util
 */
export async function assertTodoistLabelsExist(client: FetchClient, names: readonly string[]): Promise<void> {
    if (names.length === 0) {
        return;
    }

    const [personal, shared] = await Promise.all([
        fetchAllTodoistPages(client, TodoistLabelList, {}),
        fetchAllTodoistPages(client, TodoistSharedLabelList, {}),
    ]);
    const known = new Set([...personal.map(label => label.name), ...shared]);
    const unknown = names.filter(name => !known.has(name));
    if (unknown.length > 0) {
        throw new UsageError(
            `Unknown label ${unknown.join(', ')}: labels are never created here. Existing labels: ` +
                `${[...known].join(', ') || 'none'}.`,
        );
    }
}
