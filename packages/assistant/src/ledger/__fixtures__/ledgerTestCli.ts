/**
 * The ledger commands alone, for the command tests to run as a process: the ledger file comes from
 * `LEDGER_TEST_DATABASE`, and nothing reaches a real service. Sources: `slack`, `whatsapp` and `gmail` as a consumer
 * would name them (WhatsApp failing on a missing chats file, Gmail on a fake mailbox), `tasks`, a source defined here
 * with a cursor and a gap, and `broken`, which always fails.
 */
import { readFile } from 'node:fs/promises';

import { execute } from '@nzyme/cli-core/execute.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

import { defineLedgerCommands } from '../defineLedgerCommands.js';
import { defineGmailLedgerSource } from '../sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from '../sources/whatsapp/defineWhatsAppLedgerSource.js';
import type { WhatsAppChats } from '../sources/whatsapp/WhatsAppTypes.js';
import { insertLedgerItems } from '../store/insertLedgerItems.js';
import { readSyncState } from '../store/readSyncState.js';
import { writeSyncState } from '../store/writeSyncState.js';

const LEDGER_TEST_DATABASE = defineEnvVariable('LEDGER_TEST_DATABASE');

await execute({
    name: 'assistant',
    commands: defineLedgerCommands({
        database: LEDGER_TEST_DATABASE,
        sources: [
            { name: 'slack', sync: () => Promise.resolve({ lines: ['nothing to read'] }) },
            defineWhatsAppLedgerSource({
                reader: '/nonexistent/wa.py',
                chats: async (): Promise<WhatsAppChats> => {
                    const text = await readFile('/nonexistent/chats.json', 'utf8');
                    return { groups: [text], people: [] };
                },
            }),
            defineGmailLedgerSource({
                api: () => ({
                    currentHistoryId: () => Promise.resolve('1'),
                    listMessageIds: () => Promise.resolve({ ids: [], next: undefined }),
                    listHistory: () => Promise.resolve(null),
                    getMessage: () => Promise.resolve(null),
                    listLabels: () => Promise.resolve([]),
                }),
            }),
            {
                // A task tracker's activity feed: it keeps only recent days, so a cursor older than that is a gap.
                name: 'tasks',
                sync: ({ db, now }) => {
                    const cursor = Number(readSyncState(db, 'tasks', 'cursor') ?? 0);
                    const added = insertLedgerItems(db, [
                        {
                            source: 'tasks',
                            sourceId: `event-${cursor + 1}`,
                            place: 'project-1',
                            placeName: 'Project 1',
                            title: `Task event ${cursor + 1}`,
                            happenedAt: new Date(Date.UTC(2026, 11, 10, 12, cursor + 1)),
                            syncedAt: now,
                        },
                    ]);
                    writeSyncState(db, 'tasks', 'cursor', String(cursor + 1), now);
                    return Promise.resolve({
                        lines: [`${added} new items from cursor ${cursor}`],
                        gaps: cursor === 0 ? ['activity before the last 7 days is no longer kept'] : [],
                    });
                },
            },
            { name: 'broken', sync: () => Promise.reject(new Error('The key is missing\nrun the sign-in')) },
        ],
    }),
});
