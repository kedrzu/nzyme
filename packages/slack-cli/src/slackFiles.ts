import { assertNever } from '@nzyme/utils/assertNever.js';
import { formatFileSize } from '@nzyme/utils/formatFileSize.js';

/**
 * The fields of a Slack file object this package reads. `conversations.history`,
 * `conversations.replies`, `search.messages` and `files.info` each declare their own copy of the type,
 * all structurally compatible with this one.
 */
export interface SlackApiFile {
    id?: string;
    name?: string;
    title?: string;
    filetype?: string;
    pretty_type?: string;
    size?: number;
    mode?: string;
    is_external?: boolean;
    external_url?: string;
    url_private_download?: string;
}

/**
 * A file attached to a message, as the reading commands list it and `download` fetches it.
 * - `hosted` — uploaded to Slack, downloadable with the developer's token. `downloadUrl` is absent
 *   when the message carried only a stub (a Slack Connect file says `file_access: check_file_info`):
 *   `files.info` then supplies it.
 * - `external` — a link to another service (a Google Doc), which `download` does not fetch.
 * - `deleted` — Slack keeps a tombstone in the message after the file is removed.
 */
export type SlackFileRecord =
    | SlackHostedFileRecord
    | { kind: 'external'; id: string; name: string; url: string | undefined }
    | { kind: 'deleted'; id: string };

/** A file uploaded to Slack — the only kind `download` fetches. */
export interface SlackHostedFileRecord {
    kind: 'hosted';
    id: string;
    name: string;
    /** Slack's readable type (`PDF`), or its short one (`pdf`). */
    type: string | undefined;
    size: number | undefined;
    downloadUrl: string | undefined;
}

/**
 * Maps a message's file objects to the records the commands work with. A file without an id is
 * dropped: nothing could name it to `download`, and Slack always sends one.
 * @__NO_SIDE_EFFECTS__
 */
export function toSlackFileRecords(files: SlackApiFile[] | undefined): SlackFileRecord[] {
    const records: SlackFileRecord[] = [];
    for (const file of files ?? []) {
        const record = toSlackFileRecord(file);
        if (record) {
            records.push(record);
        }
    }

    return records;
}

/**
 * Maps one Slack file object to its record, or `undefined` when it carries no id.
 * @__NO_SIDE_EFFECTS__
 */
export function toSlackFileRecord(file: SlackApiFile): SlackFileRecord | undefined {
    const { id } = file;
    if (!id) {
        return undefined;
    }

    const name = file.name ?? file.title ?? id;
    if (file.mode === 'tombstone') {
        return { kind: 'deleted', id };
    }
    if (file.is_external || file.mode === 'external') {
        return { kind: 'external', id, name, url: file.external_url };
    }

    return {
        kind: 'hosted',
        id,
        name,
        type: file.pretty_type ?? file.filetype,
        size: file.size,
        downloadUrl: file.url_private_download,
    };
}

/**
 * One line per file, as `read` and `search` print it under a message's body. A hosted file names its
 * id — what `download` takes; an external one names its link, since other tools read those.
 * @__NO_SIDE_EFFECTS__
 */
export function formatSlackFile(file: SlackFileRecord): string {
    switch (file.kind) {
        case 'hosted': {
            const details = [file.type, file.size != null ? formatFileSize(file.size) : undefined].filter(Boolean);
            const suffix = details.length > 0 ? ` (${details.join(', ')})` : '';
            return `📎 ${file.name}${suffix} — file ${file.id}`;
        }
        case 'external':
            return `📎 ${file.name} (external link, not downloadable)${file.url ? ` — ${file.url}` : ''}`;
        case 'deleted':
            return `📎 (deleted file ${file.id})`;
        default:
            return assertNever(file, 'Unhandled Slack file kind');
    }
}
