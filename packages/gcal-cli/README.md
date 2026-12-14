# @nzyme/gcal-cli

Google Calendar commands for agents: the signed-in account's events, and when other people's calendars
are busy or their owners away, without ever learning what they are doing. No command creates, changes or
deletes an event, a calendar or its sharing. An agent calls a CLI command, so no tool schema sits in its
context in every session.

Sign-in, token storage and the Google Cloud app are in [`@nzyme/google-auth`](../google-auth). Why the
Google CLIs are built this way: `docs/decisions/google-clis-on-official-sdks-with-tokens-in-secret-stores.md`.

## Installation

```bash
bun add @nzyme/gcal-cli @nzyme/cli-core
```

## Register

Spread the commands into the product CLI's `execute` (its `packages/cli`,
`docs/decisions/product-clis-over-nzyme-plugins.md`):

```ts
// packages/cli/src/cli.ts
import { execute } from '@nzyme/cli-core/execute.js';
import { defineCalendarCommands } from '@nzyme/gcal-cli/defineCalendarCommands.js';

import { AppGoogleClients } from '@acme/app/AppGoogleClients.js';
import { PersonalStore } from '@acme/secrets/PersonalStore.js';
import { CALENDAR_TOKENS } from '@acme/secrets/secrets.js';

await execute({
    name: 'acme',
    commands: [
        // ...the product's other commands
        ...defineCalendarCommands({
            auth: {
                store: PersonalStore,
                tokens: CALENDAR_TOKENS,
                client: AppGoogleClients,
                accounts: ['*@acme.com'],
            },
        }),
    ],
});
```

## Before the first use

1. Create the Google Cloud app, enable the Google Calendar API, and declare and store `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET` behind your `GoogleClientProvider`
   ([`@nzyme/google-auth`](../google-auth#the-google-cloud-app)).
2. Declare `CALENDAR_TOKENS` in the product's `@<product>/secrets` (`packages/secrets/src/secrets.ts`), and
   pass a per-developer store (the keychain) as `store`, never the shared team store: anyone who reads the
   shared store could act as every account signed in ([why](../google-auth#token-storage)).
3. **The user runs `calendar auth`, not the agent.** It opens a browser; `--no-browser` only prints the URL.

## Options

|Option|Default|Meaning|
|-|-|-|
|`auth`|required|The `GoogleAuthOptions` of [`@nzyme/google-auth`](../google-auth#options): `store`, `tokens`, `client`, `accounts`|
|`prefix`|`calendar`|The command path prefix, space-separated|

The token's scopes are `calendar.events` (reading events), `calendar.events.freebusy` (busy times) and
`calendar.calendars.readonly` (a calendar's properties, the primary calendar's id as the account's address).
None of them reaches sharing settings or the calendars themselves.

## Commands

`--account <email>` selects the account on every command but `auth` and `accounts`; it is needed only when
several accounts are usable.

Times: `--from` (default today 00:00) and `--to` (default 7 days later) take a date (`2026-12-15`) or a
date-time (`2026-12-15T09:30`, optionally with an offset). A date as `--to` is included whole. Times without an
offset are read, and every time is printed, in `--tz`: an IANA time zone, by default the machine's.

|Command|Does|
|-|-|
|`calendar events`|The events of the account's primary calendar, or of `--calendar <id>`, recurring ones expanded: when, title, type unless default, the account's response, organizer, attendee count, conference link, location and id|
|`calendar busy <calendar…>`|For each calendar (an email address or a calendar id): its busy intervals merged, its out-of-office intervals marked `away`, or `free`|

## Privacy and safety limits

- `busy` asks Google only when a calendar is busy (free/busy has no titles) and reads only the start and end
  of out-of-office events: an out-of-office title is its owner's own text and is never fetched or printed.
- A calendar Google reports an error for is printed as `<id>: not readable (<reason>)`, never as free. An
  out-of-office read Google refuses is a note under the calendar; its busy times still stand.
- No command creates, changes or deletes an event, a calendar or its sharing, though the `calendar.events`
  scope would allow editing events. The guarantee is held by tests: a scan of the sources for the forbidden
  calls, and a recording fake API that fails on any other request.
- An account the project's `auth.accounts` excludes is listed as `not allowed` and cannot be used.
