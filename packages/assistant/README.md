# @nzyme/assistant

What personal assistants share. First part: the **ledger**, a SQLite file on the person's machine that
records everything that reached them through the sources an agent reads (mail, chats, a task tracker…)
and what the agent made of it: processed with an outcome, the link it led to, told to the person,
linked to the matters it belongs to. `ledger sync` brings in what is new from each source, so nothing
depends on a search the agent happened to compose.

Bun only: the ledger runs on `bun:sqlite` with Drizzle, and the commands on `@nzyme/cli-core`.

## Installation

```bash
bun add @nzyme/assistant @nzyme/cli-core @nzyme/ioc
```

## Register the commands in a CLI

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';

import { defineLedgerCommands } from '@nzyme/assistant/ledger/defineLedgerCommands.js';
import { defineGmailLedgerSource } from '@nzyme/assistant/ledger/sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from '@nzyme/assistant/ledger/sources/whatsapp/defineWhatsAppLedgerSource.js';
import { execute } from '@nzyme/cli-core/execute.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** The ledger file; tests point it at a temp file. */
const MY_LEDGER = defineEnvVariable('MY_LEDGER', {
    default: () => join(homedir(), '.my-assistant', 'ledger.sqlite'),
});

await execute({
    name: 'my-cli',
    commands: [
        ...defineLedgerCommands({
            database: MY_LEDGER,
            // Synced in this order: a long first import best last.
            sources: [
                defineWhatsAppLedgerSource({ script: '/path/to/wa.py', chats: 'all' }),
                // The sign-in the project's `gmail` commands use (`defineGoogleAuth` from `@nzyme/google-auth`).
                defineGmailLedgerSource({ name: 'gmail-personal', auth: MY_GMAIL_AUTH }),
            ],
        }),
    ],
});
```

Options: `database` (any `Injectable<string>`: the file's path, created with its folder on first use),
`sources`, `prefix` (default `ledger`). Defining throws when two sources share a name, or one is named
`agent` (what `note` records).

Each command binds `database` to `LedgerDatabasePath` in its own container, and the sources depend on
`LedgerDatabase`, the ledger opened at that path. A source is a service resolved only by the `sync` that
reads it, inside that source's own line: `status`, `list` and `--help` never touch a sign-in, `sync slack`
never touches Gmail's, and a key that cannot be resolved fails its source alone.

The file is opened per command run and every migration it has not had is applied then, so a schema change
reaches every user with no step of theirs. The migrations ship in the package (`migrations/ledger/`).

## Commands

|Command|Does|
|-|-|
|`sync [<source>]`|Brings in what is new from every source, or one: one line per source, `<name>: NOT SYNCED: …` for what it could not read, `<name>: FAILED: …` when it failed (the others still sync).|
|`status`|Counts new, untold and triage items per source and place.|
|`list`|Lists items, oldest first, one tab-separated line each; filters by state, source, place, author, time, matter, outcome and words.|
|`show <id>`|One item: where it is, its state, its matters.|
|`mark <ids…>` / `mark --place/--author --through <id>`|Marks items processed with an outcome (`task`, `comment`, `archived`, `nothing`, `triage`, `handled`) and the link it led to.|
|`told <ids…>`|Marks items brought up with the person.|
|`link` / `unlink <ids…> --matter <url>`|Ties items to a matter, or undoes a wrong tie.|
|`note <title> --link <url>`|Records something the agent did, for the person to be told.|

## Built-in sources

- **Gmail** — `defineGmailLedgerSource({ auth, account?, name?, handledLabel?, link? })`: every message
  that reached the person, its thread the place, goes on from Gmail's `historyId`. `handledLabel` takes
  mail with that label in as `handled` at the first sync (work done before the ledger). It reads through
  `CreateGmailSyncApiCommand`.
- **WhatsApp** — `defineWhatsAppLedgerSource({ script, chats, name? })`, read from the macOS desktop app
  through the `whatsapp` skill's `wa.py` (`script`), by `ReadWhatsAppCommand`: `chats: 'all'` reads every
  chat, or a function returns the only chats read (`{ groups, people }`).

Tests and evals replace what a source reads through in the root container, before running the commands:

```ts
const container = createContainer();
container.set(CreateGmailSyncApiCommand, () => Promise.resolve(fakeMailbox));
container.set(ReadWhatsAppCommand, ({ chat, since }) => Promise.resolve(fakePhone(chat, since)));
await execute({ name: 'my-cli', container, commands: defineLedgerCommands({ database, sources }) });
```

## Add a source

`defineLedgerSource` defines one: a service scoped to the command, with a `name` (stored on its items and
cursors), `countedWhole` when `status` should count it in one row (its places are too many to list), its
`deps` and a `setup` returning `sync(now)`. Store with the functions under
`@nzyme/assistant/ledger/store/`. A cursor goes in `sync_state`, written only after everything it covers is
stored; what cannot be read any more is a gap:

```ts
import { LedgerDatabase } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { defineLedgerSource } from '@nzyme/assistant/ledger/LedgerSource.js';
import { insertLedgerItems } from '@nzyme/assistant/ledger/store/insertLedgerItems.js';
import { readSyncState } from '@nzyme/assistant/ledger/store/readSyncState.js';
import { writeSyncState } from '@nzyme/assistant/ledger/store/writeSyncState.js';

export const TasksLedgerSource = defineLedgerSource({
    name: 'tasks',
    deps: { db: LedgerDatabase, token: TASKS_TOKEN, readActivity: ReadTasksActivityCommand },
    setup: ({ db, token, readActivity }) => ({
        async sync(now) {
            const feed = await readActivity({ token, cursor: readSyncState(db, 'tasks', 'cursor') });
            const added = insertLedgerItems(db, feed.events.map(event => toItem(event, now)));
            writeSyncState(db, 'tasks', 'cursor', feed.cursor, now);
            return {
                lines: [`${added} new items of ${feed.events.length} events read`],
                // The feed keeps a week: a cursor older than that missed what came in between.
                gaps: feed.expired ? ['activity older than 7 days is no longer kept'] : [],
            };
        },
    }),
});
```

A thrown error, or a dependency that cannot be resolved (`TASKS_TOKEN` not set), is the source's `FAILED`
line (its message's first line), so throw one that says what to do ("sign in again with …").
