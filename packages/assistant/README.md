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
                defineWhatsAppLedgerSource({ reader: '/path/to/wa.py', chats: 'all' }),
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
  mail with that label in as `handled` at the first sync (work done before the ledger). `api` replaces
  `auth` with a fake.
- **WhatsApp** — `defineWhatsAppLedgerSource({ reader, chats, name? })`, read from the macOS desktop app
  through the `whatsapp` skill's `wa.py`: `chats: 'all'` reads every chat, or a function returns the
  only chats read (`{ groups, people }`). `reader` may be a function in place of the script.

## Add a source

A source is an object: a `name` (stored on its items and its cursors), a `sync` that stores what is new
and reports it, and `countedWhole` when `status` should count it in one row (its places are too many to
list). Store with the functions under `@nzyme/assistant/ledger/store/`. A cursor goes in `sync_state`,
written only after everything it covers is stored; what cannot be read any more is a gap:

```ts
import type { LedgerSource } from '@nzyme/assistant/ledger/LedgerSource.js';
import { insertLedgerItems } from '@nzyme/assistant/ledger/store/insertLedgerItems.js';
import { readSyncState } from '@nzyme/assistant/ledger/store/readSyncState.js';
import { writeSyncState } from '@nzyme/assistant/ledger/store/writeSyncState.js';

export function defineTasksLedgerSource(options: { token: Injectable<string> }): LedgerSource {
    return {
        name: 'tasks',
        async sync({ db, now, container }) {
            const cursor = readSyncState(db, 'tasks', 'cursor');
            const feed = await readActivity(container.resolve(options.token), cursor);
            const added = insertLedgerItems(db, feed.events.map(event => toItem(event, now)));
            writeSyncState(db, 'tasks', 'cursor', feed.cursor, now);
            return {
                lines: [`${added} new items of ${feed.events.length} events read`],
                // The feed keeps a week: a cursor older than that missed what came in between.
                gaps: feed.expired ? ['activity older than 7 days is no longer kept'] : [],
            };
        },
    };
}
```

A thrown error is the source's `FAILED` line (its message's first line), so throw one that says what to
do ("sign in again with …").
