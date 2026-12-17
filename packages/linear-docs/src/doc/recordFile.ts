import type { LinearProject } from '../backend/LinearDocsBackend.js';

import { parseDocFile, serializeDocFile } from './codec.js';

/** A Linear record whose text a file mirrors: a document, or a project as its overview. */
export interface MirroredRecord {
    id: string;
    title: string;
    content: string;
}

/**
 * A project as the record its `overview.md` mirrors: its name is the heading, its content the text.
 * @__NO_SIDE_EFFECTS__
 */
export function overviewRecord(project: LinearProject): MirroredRecord {
    return { id: project.id, title: project.name, content: project.content };
}

/**
 * The local file a Linear record is written as. Its local-only frontmatter keys (an `outline:` id) come from the
 * local side, as Linear does not know them.
 * @__NO_SIDE_EFFECTS__
 */
export function recordFile(record: MirroredRecord, extra: Record<string, unknown>): string {
    return serializeDocFile({ id: record.id, title: record.title, text: record.content, extra });
}

/**
 * Whether a file (a stored merge base) holds the record's title and text. Linear's `updatedAt` does not move when only
 * a document's text changes, so a change in Linear is told by comparing the text itself.
 * @__NO_SIDE_EFFECTS__
 */
export function holdsRecordText(file: string, record: MirroredRecord): boolean {
    const { doc } = parseDocFile(file, 'file.md');
    return doc.title === record.title && doc.text === record.content;
}
