# @nzyme/fireflies-cli

[Fireflies.ai](https://fireflies.ai) meeting transcripts for agents: list your own meetings, write one
to a Markdown file, delete one. The transcript goes straight to a file and only its path is printed, so
an hour-long meeting never passes through an agent's context.

## Installation

```bash
bun add @nzyme/fireflies-cli @nzyme/cli-core @nzyme/ioc
```

## Get your API key

Every user brings their own key; the package ships none. The key acts as you: it sees and deletes the
meetings you own.

1. Sign in to Fireflies and open **Settings → Developer settings**.
2. Copy the **API key**.
3. Keep it in the project's secret store, never in the repo:

   ```sh
   bun secrets set FIREFLIES_API_KEY --prompt="Fireflies API key: Settings → Developer settings"
   ```

## Register the commands in a CLI

Declare the secret next to the project's others:

```ts
// secrets.ts
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

export const FIREFLIES_API_KEY = defineSecret('FIREFLIES_API_KEY', {
    description: 'Fireflies API key, from Fireflies → Settings → Developer settings',
});
```

Then spread the commands into the CLI:

```ts
import { execute } from '@nzyme/cli-core/execute.js';
import { defineFirefliesCommands } from '@nzyme/fireflies-cli/defineFirefliesCommands.js';

import { FIREFLIES_API_KEY } from './secrets.js';

await execute({
    name: 'my-cli',
    container,
    commands: [...defineFirefliesCommands({ apiKey: FIREFLIES_API_KEY })],
});
```

Options: `apiKey` (any `Injectable<string>`; a declared secret is one), `prefix` (default `fireflies`),
`endpoint` (default `https://api.fireflies.ai/graphql`). The key is resolved only when a command sends
a request, so `--help` works without it; a secret that is not set fails with one line naming the
`secrets set` command.

## Call Fireflies from your own code

`defineFirefliesClient({ apiKey, endpoint? })` is the client the commands use, as a service: a unit that calls
Fireflies declares it in its `deps` and sends a GraphQL document through it,
`client<T>({ operation: 'transcript', query, variables, nullOn: ['object_not_found'] })`, which returns the field
`operation` names. Rate limits are waited out; every failure is a `FirefliesError` that never carries the key. A test
replaces the client with `container.set(Client, fake)`.

## Commands

|Command|Does|
|-|-|
|`meetings [--since <YYYY-MM-DD>] [--json]`|Lists the meetings you organised, newest first, every page: id, local date and time, minutes, summary status, title; then `# N meetings, M min`. `--json` prints `{ meetings, totalMinutes }`.|
|`transcript <id> --to <file>`|Writes the meeting as Markdown and prints the file's absolute path. Never overwrites an existing file.|
|`delete <id>`|Deletes the meeting permanently (transcript, summary, recording) and prints what was deleted.|

The document `transcript` writes:

```md
# 2026-12-09 14:05 Weekly sync

- Date: 2026-12-09 14:05 (Europe/Warsaw)
- Duration: 45 min
- Participants: Anna Nowak <anna@example.com>, bob@example.com
- Fireflies meeting: 01JMEET (https://app.fireflies.ai/view/01JMEET)

## Summary

…Fireflies' overview…

### Action items

…

## Transcript

**Anna Nowak** [00:01]: Hello everyone. Let us start.

**Bob** [01:02]: Sure.
```

The heading is the title `@nzyme/outline`'s sync gives the document, so file names sort by date. The
time zone is the machine's. `## Summary` appears only when Fireflies has one. Consecutive sentences of
one speaker form one paragraph, stamped with the minute and second it starts at.

## Limits

Fireflies' Free plan allows 30 requests a minute and 500 a day, and any plan 10 deletions a minute. A
rate-limited request waits until Fireflies says it may retry and is sent again, as long as that is
within about a minute; a longer wait (the daily limit) fails the command, naming when requests resume.
Only a meeting's owner can delete it; deletion cannot be undone.
