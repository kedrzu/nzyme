# @nzyme/assistant

What personal assistants share. First part: the **ledger**, a SQLite file on the person's machine that
records everything that reached them through the sources an agent reads (mail, chats, a task tracker…)
and what the agent made of it: processed with an outcome, the link it led to, told to the person,
linked to the matters it belongs to, or put off until a day. `ledger sync` brings in what is new from each source, so nothing
depends on a search the agent happened to compose.

Bun only: the ledger runs on `bun:sqlite` with Drizzle, and the commands on `@nzyme/cli-core`.

## Installation

```bash
bun add @nzyme/assistant @nzyme/cli-core @nzyme/ioc
```

## Register the commands in a CLI

Bind the ledger file's path once in the root container, and pass the sources:

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';

import { defineLedgerCommands } from '@nzyme/assistant/ledger/defineLedgerCommands.js';
import { LedgerDatabasePath } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { defineGmailLedgerSource } from '@nzyme/assistant/ledger/sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from '@nzyme/assistant/ledger/sources/whatsapp/defineWhatsAppLedgerSource.js';
import { execute } from '@nzyme/cli-core/execute.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

/** The ledger file, overridable from the shell. */
const MY_LEDGER = defineEnvVariable('MY_LEDGER', {
    default: () => join(homedir(), '.my-assistant', 'ledger.sqlite'),
});

const container = createContainer();
container.set(LedgerDatabasePath, container.resolve(MY_LEDGER));

await execute({
    name: 'my-cli',
    container,
    commands: [
        ...defineLedgerCommands({
            // Synced in this order: a long first import best last.
            sources: [
                defineWhatsAppLedgerSource({ chats: 'all' }),
                // The client the project's `gmail` commands sign in with (`defineGmailClient` of `@nzyme/gmail-cli`).
                defineGmailLedgerSource({ gmail: MyGmail }),
            ],
        }),
    ],
});
```

Options: `sources`, `deferralHandler` ([below](#act-on-deferred-items)), `prefix` (default `ledger`). Defining
throws when two sources share a name, one is named `agent` (what `note` records), or the deferral handler names an
action `review` or `gone`.

What the package provides, all through the container:

|Unit|Kind|Is|
|-|-|-|
|`LedgerDatabasePath`|interface|The file's path; the consumer binds it. The file and its folder are created on first use.|
|`LedgerDatabase`|service|The ledger opened at that path, every migration it has not had applied.|
|`LedgerItems`|service|The items: what a source stores and finds (`insert`, `findStoredSourceIds`, `findNewest…Time`, `updateLinks`), and what the commands list and mark.|
|`LedgerDeferrals`|service|What is put off until a day, at most one open deferral per item: `defer`, `listOpen`, `listExpired`, `finish`.|
|`LedgerCursors`|service|Where each source goes on from (`read`, `write`, `delete` in `sync_state`).|
|`LedgerClock`|interface|The time now, as the commands record it; the system clock by default.|

A source is a service resolved only by the `sync` that reads it, inside that source's own line: `status`,
`list` and `--help` resolve no source and no sign-in, `sync slack` never touches Gmail's, and a source
whose sign-in or key cannot be resolved fails alone. The file is opened on a command's first read, and every
migration it has not had is applied then, so a schema change reaches every user with no step of theirs. The
migrations ship in the package (`migrations/ledger/`).

## Commands

|Command|Does|
|-|-|
|`sync [<source>]`|Brings in what is new from every source, or one: one line per source, `<name>: NOT SYNCED: …` for what it could not read, `<name>: FAILED: …` when it failed (the others still sync).|
|`refilter [<source>]`|Asks the filter of every source that has one (Gmail's `skip`), or of one, again about its items still new, after it changed: those it filters now are marked `filtered`, processed and told. Items already processed keep their outcome.|
|`status`|Counts new, untold and triage items per source and place.|
|`list`|Lists items, oldest first, one tab-separated line each; filters by state, source, place, author, time, matter, outcome and words.|
|`show <id>`|One item: where it is, its state, its matters.|
|`mark <ids…>` / `mark --place/--author --through <id>`|Marks items processed with an outcome (`task`, `comment`, `archived`, `nothing`, `triage`, `handled`) and the link it led to. `filtered` is a source's verdict alone: `mark` and `note` refuse it, `list --outcome filtered` finds it.|
|`told <ids…>`|Marks items brought up with the person.|
|`link` / `unlink <ids…> --matter <url>`|Ties items to a matter, or undoes a wrong tie.|
|`note <title> --link <url>`|Records something the agent did, for the person to be told.|
|`defer <ids…> (--until <day> \| --days <n>)`|Puts items off until the start of a local day: the one named, or the one `n` days after each happened. `--then` says what is done then: `review` (the default: back to the queue as new) or an action of the consumer's handler. `--note` says what to look at. Deferring again replaces the day, note and action. It does not mark the item processed; `mark` does.|
|`deferred`|Lists what is deferred, the soonest first: id, day, source, title, note.|
|`expire [--dry-run [--on <day>]]`|Deals with the items whose day has come; run it before the agent reads the queue. One line per item: id, what was done, why, title, note. One that fails is `FAILED` and stays deferred, the others go on, and the command exits 1. A dry run changes nothing and may look at a day to come.|

## Built-in sources

- **Gmail** — `defineGmailLedgerSource({ gmail, account?, handledLabel?, skip?, link? })`, the source `gmail`: every message
  that reached the person, its thread the place, goes on from Gmail's `historyId`. `gmail` is the client
  from `defineGmailClient` (`@nzyme/gmail-cli`), so the source signs in as the project's `gmail` commands do
  and its errors name their sign-in command. `handledLabel` takes mail with that label in as `handled` at
  the first sync (work done before the ledger). `skip` is asked of every message a sync reads, with its
  `GmailMessageSummary` (`@nzyme/gmail-cli`: sender, recipients, subject, label names, time; no body), and
  may be async; `true` takes it in processed and told as `filtered`, so mail the agent need not read (accepted
  newsletters, tool notifications) stays in the ledger but never lists as new or untold:
  `skip: message => message.labels.includes('AI/Skip')`. The handled label wins over it at the first sync.
  After changing `skip`, `ledger refilter gmail` asks it again of the items still new, reading their metadata
  at the pace of a sync.
- **WhatsApp** — `defineWhatsAppLedgerSource({ chats })`, the source `whatsapp`, read in-process from the macOS
  desktop app's database through `@nzyme/whatsapp-cli`, opened by `OpenWhatsAppDatabaseCommand` (a test sets a
  fake database in its place): `chats: 'all'` reads every chat, or a function returns the only chats read
  (`{ groups, people }`): a person is the chat with their JID, a group the group chat with that name (case and
  diacritics ignored). A listed chat that no chat or several match is `NOT SYNCED`. `chats: 'all'` also takes
  `exclude`, a function returning the chats to leave out, loaded at every sync (a type error next to a list):
  `exclude: async () => ['Family', '48500@s.whatsapp.net', /sigma/i, chat => chat.kind === 'broadcast']`. A string
  containing `@` is the chat with exactly that JID; any other string is every chat of any kind whose name equals it,
  case and diacritics ignored; a `RegExp` is tested against the name; a function gets the whole chat. At every
  sync the phone's chats, those the app marks removed included, are matched again, so a chat created later is caught,
  and the database is asked not to read the matched ones: their messages are never read nor stored. The report line
  ends `; N chats left out` (chats the matchers hit, whether or not they had new messages); a matcher that hits
  nothing is fine. What a chat stored before it was excluded stays in the ledger, and a chat taken back out of
  `exclude` comes in only from the source's one cursor on. A database
  that is missing or cannot be read (no Full Disk Access) fails the source with what to do.

## Add a source

`defineLedgerSource` defines one: a service scoped to the command, with a `name` (stored on its items and
cursors), `countedWhole` when `status` should count it in one row (its places are too many to list), its
`deps` and a `setup` returning `sync(now)`; with `refilters: true`, also `refilter(now)`, which
`ledger refilter` runs. It stores through `LedgerItems` and keeps its cursor in
`LedgerCursors`, written only after everything it covers is stored; what cannot be read any more is a gap.
A task tracker's activity feed, with the vendor's client from its own package:

```ts
import { LedgerCursors } from '@nzyme/assistant/ledger/LedgerCursors.js';
import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import { defineLedgerSource } from '@nzyme/assistant/ledger/LedgerSource.js';

export const TodoistLedgerSource = defineLedgerSource({
    name: 'todoist',
    countedWhole: true,
    deps: { todoist: TodoistClient, items: LedgerItems, cursors: LedgerCursors },
    setup: ({ todoist, items, cursors }) => ({
        async sync(now) {
            const feed = await todoist.activity({ cursor: cursors.read('todoist', 'cursor') });
            const added = items.insert(feed.events.map(event => toItem(event, now)));
            cursors.write({ source: 'todoist', key: 'cursor', value: feed.cursor, at: now });
            return {
                lines: [`${added} new items of ${feed.events.length} events read`],
                // The feed keeps a week: a cursor older than that missed what came in between.
                gaps: feed.expired ? ['activity older than 7 days is no longer kept'] : [],
            };
        },
    }),
});
```

A thrown error, or a dependency that cannot be resolved (the client's key not set), is the source's
`FAILED` line (its message's first line), so throw one that says what to do ("sign in again with …").

## Act on deferred items

By default an expired item returns to the queue, for the agent to look at again. A `deferralHandler` lets `expire`
finish some of them without an agent. `defineLedgerDeferralHandler` defines one, as `defineLedgerSource` does a
source: a service scoped to the command, resolved only once a command meets an item it `covers`, and one instance
for that whole command, so it may cache what it reads.

```ts
import { defineLedgerDeferralHandler } from '@nzyme/assistant/ledger/LedgerDeferralHandler.js';

export const TaskDeferralHandler = defineLedgerDeferralHandler({
    name: 'TaskDeferralHandler',
    // What `defer --then` takes besides `review`, and what `--help` says each does.
    actions: { close: 'the task is closed' },
    covers: item => item.source === 'todoist',
    deps: { todoist: TodoistClient },
    setup: ({ todoist }) => ({
        async choose(item, action) {
            await todoist.setLabel(item.place, 'auto-close', action === 'close');
        },
        async decide({ item }) {
            const task = await todoist.getTask(item.place);
            if (!task) {
                return { result: 'gone', reason: 'deleted' };
            }
            return task.labels.includes('auto-close')
                ? { result: 'close', reason: 'labelled auto-close' }
                : { result: 'review', reason: 'no label' };
        },
        async perform({ item }) {
            await todoist.close(item.place);
        },
    }),
});
```

- `choose(item, action)` runs in `defer`, before the deferral is stored: it records the action where the person can
  see and change it, and with `null` (`--then review`) clears it. `defer` refuses an action for an item the handler
  does not cover before anything is written.
- `decide(deferral)` runs in `expire` and answers from the item's state **now**, since the person may have removed the
  label meanwhile: one of the actions, `review`, or `gone` when nothing is left to act on, with a short reason. It
  changes nothing: a dry run only decides.
- `perform(deferral, action)` does what was decided. When it throws, the item stays deferred.

An item no handler covers always goes to `review`.

## Test with the container

A source's test resolves it from a test container in a command's scope, with the ledger in a temp file and
only the outside world replaced: its client (`container.set`), or the vendor's API behind it.

```ts
import { CommandScope } from '@nzyme/cli-core/Command.js';
import { createTestContainer } from '@nzyme/ioc-testing/createTestContainer.js';

const { container } = createTestContainer();
container.set(LedgerDatabasePath, join(tempDir, 'ledger.sqlite'));
container.set(TodoistClient, { activity: () => Promise.resolve({ events: [event], cursor: 'c2', expired: false }) });

const report = await container.createChild(CommandScope).resolve(TodoistLedgerSource).sync(now);

expect(report.lines).toEqual(['1 new items of 1 events read']);
expect(container.resolve(LedgerCursors).read('todoist', 'cursor')).toBe('c2');
```

The commands run the same way, in-process, with `runCommands` from `@nzyme/cli-core/__fixtures__/runCommands.js`
on a container holding the same overrides; an override of a unit scoped to the command (a client depending
on a sign-in) goes behind the vendor's API instead, as the Gmail source's tests do with `GoogleEndpoints`.
