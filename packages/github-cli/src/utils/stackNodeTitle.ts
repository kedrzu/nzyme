import { UsageError } from '@nzyme/cli-core';

import { NODE_TITLE_SEPARATOR } from './buildTaskPrTitle.js';

/**
 * Read a stacked PR node's logical name back from its pull request title — the text after the last
 * ` — `, which `buildTaskPrTitle` puts last.
 * @util
 *
 * The last separator, not the first: a task title may itself contain ` — `, while a node title never
 * does (`assertValidNodeTitle`).
 *
 * @returns the node title, or `undefined` when the title carries none.
 * @__NO_SIDE_EFFECTS__
 */
export function readNodeTitle(prTitle: string): string | undefined {
    const index = prTitle.lastIndexOf(NODE_TITLE_SEPARATOR);
    if (index === -1) {
        return undefined;
    }

    const nodeTitle = prTitle.slice(index + NODE_TITLE_SEPARATOR.length).trim();
    return nodeTitle === '' ? undefined : nodeTitle;
}

/**
 * Refuse a stacked PR node title that could not be read back from the pull request title: blank, on
 * several lines, or containing the ` — ` separator itself.
 * @util
 */
export function assertValidNodeTitle(nodeTitle: string): void {
    if (nodeTitle.trim() === '') {
        throw new UsageError('A stack node title must not be blank.');
    }

    if (/[\r\n]/.test(nodeTitle)) {
        throw new UsageError(`A stack node title must be one line: "${nodeTitle}".`);
    }

    if (nodeTitle.includes(NODE_TITLE_SEPARATOR)) {
        throw new UsageError(
            `A stack node title must not contain "${NODE_TITLE_SEPARATOR.trim()}" — ` +
                `it separates the node title in the pull request title: "${nodeTitle}".`,
        );
    }
}
