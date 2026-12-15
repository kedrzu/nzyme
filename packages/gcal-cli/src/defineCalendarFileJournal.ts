import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { Service } from '@nzyme/ioc/Service.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type { CalendarJournal } from './CalendarJournal.js';

/** Options of {@link defineCalendarFileJournal}. */
export interface CalendarFileJournalOptions {
    /** The JSONL file, absolute; it and its directory are created on the first write. */
    path: string;
    /** The service's name in the container. Default `CalendarFileJournal`. */
    name?: string;
}

/**
 * A {@link CalendarJournal} appending each entry as one JSON line to a file, for the `journal` option.
 * The file is only ever appended to, so it holds every write since it was first made.
 * @__NO_SIDE_EFFECTS__
 */
export function defineCalendarFileJournal(options: CalendarFileJournalOptions): Service<CalendarJournal> {
    const { path, name = 'CalendarFileJournal' } = options;

    return defineService<CalendarJournal>({
        name,
        setup: () => ({
            async record(entry) {
                await mkdir(dirname(path), { recursive: true });
                await appendFile(path, `${JSON.stringify(entry)}\n`);
            },
        }),
    });
}
