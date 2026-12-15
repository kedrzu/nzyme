# @nzyme/gcal-cli

Google Calendar commands for agents: the signed-in account's events, when other people's calendars are
busy or their owners away, and the times several people could meet, without ever learning what they are
doing; and creating, changing and deleting events the account organizes, which Google tells their
attendees about. No command touches another organizer's event, a calendar or its sharing. An agent calls a CLI command, so no tool schema
sits in its context in every session.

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
|`people`|unset|The product's `CalendarPeople` service (below); registers `slots` and `timezone`, which do not exist without it|

The token's scopes are `calendar.events` (reading, creating, changing and deleting events), `calendar.events.freebusy` (busy times) and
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
|`calendar slots [--with <email>…]`|The earliest times the account and every `--with` attendee are all free: `--duration` (default `30m`) on a `--step` grid (default `15m`), at most `--limit` (default 10), from now to 14 days on unless `--from`/`--to` say otherwise. Each slot in `--tz`, then each attendee's own time for it|
|`calendar create --title <t> --start <date-time> (--duration <len> \| --end <date-time>)`|An event on the account's primary calendar; Google emails an invitation to each `--with <email>` (repeatable) and nobody else. `--meet` adds a Google Meet link, `--description` the event's text. Prints when (in `--tz`), title, attendees, Meet link, the event's link and its id|
|`calendar update <id>`|Changes an event the account organizes: `--title`, `--description`, `--start` with `--end` or `--duration` (either alone keeps the other edge), `--add-attendee`/`--remove-attendee <email>` (repeatable; the others keep their answers), `--meet`/`--no-meet`. With `--series`, the whole series; its `--start`/`--end` are then times of day in the series' own time zone. Prints the event as changed|
|`calendar delete <id>`|Deletes an event the account organizes; prints it, or `Already deleted`|
|`calendar timezone`|Writes the machine's time zone to the account's entry on the people list when it differs, printing the old and the new one|

## People

`slots` needs what Google cannot tell: which private calendars belong to whom, each person's working hours,
and where they are. The product keeps it and passes a service implementing `CalendarPeople`:

```ts
interface CalendarPerson {
    email: string; // the work account, lower-case
    privateCalendars: string[]; // calendar ids shared as free/busy, may be empty
    workingHours: WorkingHours; // { mon: [['09:00', '17:00']], … }, on the person's own clock
    timeZone: string; // IANA, current
}

interface CalendarPeople {
    list(): Promise<CalendarPerson[]>;
    setTimeZone(email: string, timeZone: string): Promise<void>;
}
```

`parseCalendarPerson(value, source)` checks a stored entry (parsed JSON) and throws an error naming the
source and the bad field, so a product keeping people as files validates them with it. Hours are `HH:MM`
pairs, start before end, `24:00` ending the day; a day left out is not worked. The time zone is not
declared by hand: each person's own run calls `calendar timezone`, since only their machine knows where
they are.

A slot lies whole within every attendee's working hours in their current time zone, so a week in which only
one side of the Atlantic has switched to daylight time moves the shared hours by one. It overlaps no busy or
out-of-office time of their work calendar or of any of their private calendars.

## Privacy and safety limits

- `busy` asks Google only when a calendar is busy (free/busy has no titles) and reads only the start and end
  of out-of-office events: an out-of-office title is its owner's own text and is never fetched or printed.
- A calendar Google reports an error for is printed as `<id>: not readable (<reason>)`, never as free. An
  out-of-office read Google refuses is a note under the calendar; its busy times still stand.
- Only `create` creates, `update` changes and `delete` deletes an event, and no command moves an event to
  another calendar or touches a calendar or its sharing, though the `calendar.events` scope would allow
  more. The guarantee is held by tests: a scan of the sources for the forbidden calls and for each write
  outside its command, and a recording fake API that fails on any other request.
- `update` and `delete` read the event first and refuse one another account organizes: a change made
  there would reach only the account's own copy, never the attendees. The id of a recurring event's
  occurrence (`events` marks it `recurring: yes`) acts on that occurrence; `--series` on the whole series,
  and a series id without `--series` is refused. With `--series`, `--start` and `--end` are times of day
  (`15:00`) read in the series' own time zone, not `--tz`, and every occurrence keeps its day: moving a
  series to another day is left to Google Calendar. Google emails the attendees about every change unless `--no-notify`.
  Each sets values rather than applying steps, so a run repeated after a timeout changes nothing more
  (`Already as asked`, `Already deleted`); after a series' time changed its occurrence ids may no longer
  exist, and the error says to list the events again.
- `create`, `update` and `delete` reach other people at once, so the product's agent runs them only after
  the person agreed to that exact change: the CLI cannot know whether they did. Its event id is a hash of the account, title, start,
  end and attendees, so running it again, after a timeout say, finds the event Google already has instead
  of creating a second one and inviting everyone twice; it prints `Already exists`. A description or
  `--meet` added on a rerun is not applied to that event. If the event was deleted, Google keeps its id:
  `create` says so, and a changed title or time makes a new one.
- `slots` reads only what `busy` reads. It never stays silent about what it could not check: a line starting
  with `warning:` names an attendee missing from the people list (then only their work calendar counts, at
  any hour) and each calendar that could not be read (left out of the search).
- An account the project's `auth.accounts` excludes is listed as `not allowed` and cannot be used.
