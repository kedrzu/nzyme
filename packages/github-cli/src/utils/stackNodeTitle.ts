import { appendManagedBlock, locateManagedBlock } from './managedPrBodyBlock.js';

const START_MARKER = '<!-- stack-node-title-start -->';
const END_MARKER = '<!-- stack-node-title-end -->';
const LABEL = '**Stack node:**';

/**
 * Read the bottom stack node's own logical title from the managed block of its PR description.
 * @util
 *
 * The bottom pull request keeps the task title on GitHub, because it is what names the stack; its own
 * part of the work lives only in this block, written by {@link upsertStackNodeTitle}.
 *
 * @returns the title, or `undefined` when the description has no block or the block holds no title.
 * @throws when the markers are not exactly one start followed by one end.
 * @__NO_SIDE_EFFECTS__
 */
export function readStackNodeTitle(body: string | null): string | undefined {
    const current = body ?? '';
    const block = locateManagedBlock({ body: current, startMarker: START_MARKER, endMarker: END_MARKER });
    if (!block) {
        return undefined;
    }

    for (const line of current.slice(block.start + START_MARKER.length, block.end).split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith(LABEL)) {
            const title = trimmed.slice(LABEL.length).trim();
            return title === '' ? undefined : title;
        }
    }

    return undefined;
}

/**
 * Write the bottom stack node's own logical title into the managed block of its PR description.
 * @util
 *
 * Only the text between the `<!-- stack-node-title-start -->` / `<!-- stack-node-title-end -->`
 * markers is ever rewritten; when the block is absent it is appended after a blank line. Everything
 * else — including the submodule PR block — stays byte-for-byte as it was.
 *
 * @returns the new body, or `null` when it would not change — so the caller skips the API call.
 * @throws when the title is blank, or when the markers are not exactly one start followed by one end:
 * rewriting a span between mismatched markers could swallow human-written text.
 * @__NO_SIDE_EFFECTS__
 */
export function upsertStackNodeTitle(body: string | null, title: string): string | null {
    // The block is one line, so a title pasted with line breaks is folded onto it.
    const normalized = title.replace(/\s+/g, ' ').trim();
    if (normalized === '') {
        throw new Error('Stack node title must not be blank');
    }

    const current = body ?? '';
    const newBlock = [START_MARKER, `${LABEL} ${normalized}`, END_MARKER].join('\n');
    const block = locateManagedBlock({ body: current, startMarker: START_MARKER, endMarker: END_MARKER });

    if (!block) {
        return appendManagedBlock(current, newBlock);
    }

    const blockEnd = block.end + END_MARKER.length;
    if (current.slice(block.start, blockEnd) === newBlock) {
        return null;
    }

    return `${current.slice(0, block.start)}${newBlock}${current.slice(blockEnd)}`;
}
