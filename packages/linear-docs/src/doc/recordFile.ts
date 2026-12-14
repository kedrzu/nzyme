import { serializeDocFile } from './codec.js';

/** A Linear record whose text a file mirrors: a document, or a project as its overview. */
export interface MirroredRecord {
    id: string;
    title: string;
    content: string;
}

/**
 * The local file a Linear record is written as. Its local-only frontmatter keys (an `outline:` id) come from the
 * local side, as Linear does not know them.
 * @__NO_SIDE_EFFECTS__
 */
export function recordFile(record: MirroredRecord, extra: Record<string, unknown>): string {
    return serializeDocFile({ id: record.id, title: record.title, text: record.content, extra });
}
