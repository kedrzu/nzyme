/**
 * The ledger commands alone, for the command tests to run as a process: the ledger file comes from
 * `LEDGER_TEST_DATABASE`, and nothing reaches a real service. Sources: `slack`, `whatsapp` and `gmail` as a consumer
 * would name them (WhatsApp failing on a missing chats file, Gmail reading a fake mailbox set in the container),
 * `tasks`, a source defined here with a cursor and a gap, and `broken`, whose key is never set.
 */
import { readFile } from 'node:fs/promises';

import { execute } from '@nzyme/cli-core/execute.js';
import type { GoogleAuthShape } from '@nzyme/google-auth/defineGoogleAuth.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';
import { defineService } from '@nzyme/ioc/Service.js';

import { defineLedgerCommands } from '../defineLedgerCommands.js';
import { LedgerDatabase } from '../LedgerDatabase.js';
import { defineLedgerSource } from '../LedgerSource.js';
import { CreateGmailSyncApiCommand } from '../sources/gmail/CreateGmailSyncApiCommand.js';
import { defineGmailLedgerSource } from '../sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from '../sources/whatsapp/defineWhatsAppLedgerSource.js';
import type { WhatsAppChats } from '../sources/whatsapp/WhatsAppTypes.js';
import { insertLedgerItems } from '../store/insertLedgerItems.js';
import { readSyncState } from '../store/readSyncState.js';
import { writeSyncState } from '../store/writeSyncState.js';

const LEDGER_TEST_DATABASE = defineEnvVariable('LEDGER_TEST_DATABASE');
/** Never set: the `broken` source cannot resolve it. */
const LEDGER_TEST_MISSING_KEY = defineEnvVariable('LEDGER_TEST_MISSING_KEY');

/** No account is ever authorised: the Gmail source reads the fake mailbox below. */
const TestGoogleAuth = defineService<GoogleAuthShape>({
    name: 'TestGoogleAuth',
    setup: () => ({
        readTokens: () => Promise.resolve(undefined),
        writeTokens: () => Promise.resolve(),
        secretName: 'GMAIL_TOKENS',
        clients: { getClient: () => Promise.reject(new Error('No Google client in tests')) },
        allowed: undefined,
        endpoints: {},
    }),
});

const container = createContainer();
container.set(CreateGmailSyncApiCommand, () =>
    Promise.resolve({
        currentHistoryId: () => Promise.resolve('1'),
        listMessageIds: () => Promise.resolve({ ids: [], next: undefined }),
        listHistory: () => Promise.resolve(null),
        getMessage: () => Promise.resolve(null),
        listLabels: () => Promise.resolve([]),
    }),
);

await execute({
    name: 'assistant',
    container,
    commands: defineLedgerCommands({
        database: LEDGER_TEST_DATABASE,
        sources: [
            defineLedgerSource({
                name: 'slack',
                deps: {},
                setup: () => ({ sync: () => Promise.resolve({ lines: ['nothing to read'] }) }),
            }),
            defineWhatsAppLedgerSource({
                script: '/nonexistent/wa.py',
                chats: async (): Promise<WhatsAppChats> => {
                    const text = await readFile('/nonexistent/chats.json', 'utf8');
                    return { groups: [text], people: [] };
                },
            }),
            defineGmailLedgerSource({ auth: TestGoogleAuth }),
            defineLedgerSource({
                // A task tracker's activity feed: it keeps only recent days, so a cursor older than that is a gap.
                name: 'tasks',
                deps: { db: LedgerDatabase },
                setup: ({ db }) => ({
                    sync(now) {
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
                }),
            }),
            defineLedgerSource({
                name: 'broken',
                deps: { key: LEDGER_TEST_MISSING_KEY },
                setup: ({ key }) => ({ sync: () => Promise.resolve({ lines: [`read with ${key}`] }) }),
            }),
        ],
    }),
});
