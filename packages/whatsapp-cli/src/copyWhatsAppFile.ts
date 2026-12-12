import { cp, mkdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import { formatLocalDateTime } from '@nzyme/utils/formatLocalDateTime.js';

import type { WhatsAppMessage } from './WhatsAppTypes.js';

/** Params of {@link copyWhatsAppFile}. */
export interface CopyWhatsAppFileParams {
    /** A message whose attachment was downloaded (`file.path` set). */
    message: WhatsAppMessage;
    /** Created when missing. */
    dir: string;
}

/**
 * Copies a message's downloaded attachment into a folder as `YYYY-MM-DD_HHMM_<name>` (local time), keeping its
 * modification time: a document under its original name, anything else under the app's file name. Overwrites a file
 * of the same name. Returns the copy's path, or `null` when the attachment is not on this Mac.
 */
export async function copyWhatsAppFile(params: CopyWhatsAppFileParams): Promise<string | null> {
    const { message, dir } = params;
    const source = message.file?.path;
    if (source == null) {
        return null;
    }

    let name = message.file?.name ?? basename(source);
    if (!extname(name)) {
        name += extname(source);
    }

    const stamp = formatLocalDateTime(message.time.getTime()).replace(':', '').replace(' ', '_');
    const destination = join(dir, `${stamp}_${basename(name)}`);
    await mkdir(dir, { recursive: true });
    await cp(source, destination, { preserveTimestamps: true });
    return destination;
}
