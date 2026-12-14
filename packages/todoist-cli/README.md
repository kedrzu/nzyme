# @nzyme/todoist-cli

Todoist for agents, over the official [Todoist API v1](https://developer.todoist.com/api/v1/): list,
show, add, edit, reschedule, move, close and reopen tasks, and comment on them. **Nothing in it can
delete or archive anything**, so an agent can be given full autonomy over the commands without a
per-command permission allowlist.

Two layers:

- **A typed client**: one `defineEndpoint` per Todoist operation, run by a `TodoistClient` service.
- **CLI commands**: `defineTodoistCommands()` returns them for a product CLI. List output is one
  tab-separated line per item.

## Installation

```bash
bun add @nzyme/todoist-cli @nzyme/cli-core @nzyme/ioc
```

## The token

Todoist → Settings → Integrations → Developer → **API token**. It acts as you: everything the agent
does is done under your account. Keep it in the project's secret store:

```sh
bun secrets set TODOIST_API_TOKEN --prompt="Todoist API token: Settings → Integrations → Developer"
```

## Register the commands in a CLI

```ts
// secrets.ts
import { defineSecret } from '@nzyme/secrets/defineSecret.js';

export const TODOIST_API_TOKEN = defineSecret('TODOIST_API_TOKEN', {
    description: 'Todoist API token, from Settings → Integrations → Developer',
});
```

```ts
import { execute } from '@nzyme/cli-core/execute.js';
import { defineTodoistCommands } from '@nzyme/todoist-cli/defineTodoistCommands.js';

import { TODOIST_API_TOKEN } from './secrets.js';

await execute({
    name: 'my-cli',
    commands: [
        ...defineTodoistCommands({
            apiToken: TODOIST_API_TOKEN,
            userAgent: 'my-assistant/1.0',
            commentFooter: '— my assistant',
        }),
    ],
});
```

|Option|Default|What it does|
|-|-|-|
|`apiToken`|required|An `Injectable<string>`, resolved only when a request is about to be sent; `--help`, `schema` and usage errors never resolve it.|
|`prefix`|`todoist`|The command path prefix, space-separated.|
|`userAgent`|`@nzyme/todoist-cli (+https://github.com/kedrzu/nzyme)`|Todoist logs it as the `client` of every change. Set your own: it is how `activity` tells the agent's changes from yours.|
|`commentFooter`|none|Appended to every comment after a blank line.|
|`baseUrl`|`https://api.todoist.com`|The API origin, for tests.|

## Commands

With the default prefix:

|Command|Does|
|-|-|
|`todoist schema [name] [--search] [--tag]`|Browses the committed OpenAPI spec offline (from `@nzyme/openapi-cli`).|
|`todoist get <path> [--query k=v…]`|A GET of any `/api/v1/…` path but the templates and backups, the response as one line of JSON (from `@nzyme/openapi-cli`).|
|`todoist tasks [--filter <query>] [--project] [--section] [--label]`|Active tasks: by a filter query (`today \| overdue`), or all of them narrowed by project, section or label. The filter cannot be combined with the others.|
|`todoist task show <id>`|One task in full (status, due and recurrence, labels, parent, description) and its comments.|
|`todoist completed --since <date> [--until] [--project]`|Tasks completed in a window of at most 3 months (the API's limit). `--until` defaults to now.|
|`todoist activity [--task <id>] [--event <type>] [--since] [--until]`|The activity log. `--task` gives the task's events and its comments'.|
|`todoist projects`, `todoist sections [--project]`|Ids and names, to resolve `--project` and `--section`.|
|`todoist task add <content> [--description] [--project] [--section] [--parent] [--label…] [--priority] [--due \| --date]`|Creates a task, in the Inbox by default.|
|`todoist task update <id> [--content] [--description] [--priority] [--add-label…] [--remove-label…]`|Edits a task. Labels are added and removed one by one, so labels set by hand are never dropped. It never touches the due date.|
|`todoist task reschedule <id> (--date <date> \| --due <text>)`|`--date` moves this occurrence and keeps the recurrence; `--due` sets the schedule as written (`every monday`, `no date`).|
|`todoist task move <id> (--project \| --section \| --parent)`|Moves a task; exactly one destination.|
|`todoist task close <id>`, `todoist task reopen <id>`|Completes or reopens a task. Closing a recurring task moves it to its next date; the output says so.|
|`todoist comment add <task-id> <text>`|Comments on a task, with `commentFooter` appended.|

Values:

- **Priority** is written and printed as the app shows it: `p1` is the most urgent. The API counts the
  other way round (`p1` is its `4`).
- **`--date`** takes `YYYY-MM-DD` or an RFC 3339 date-time. **`--due`** takes natural language in any
  language Todoist parses, and may recur.
- **`--since` / `--until`** take `YYYY-MM-DD` (midnight UTC; a bare `--until` includes its whole day) or
  an RFC 3339 date-time.
- Every list reads every page; a list never stops early without failing. A list longer than 100
  pages (20,000 items) fails rather than run on.

## Output

- A task line: `id  p<n>  due  content  extras`. `due` is `-`, the date, or the date with the schedule
  in parentheses when the task recurs (`2026-12-20 (every day)`). `extras` are `#<project_id>`,
  `/<section_id>`, `^<parent_id>` and `@label`, space-separated. Tabs and line breaks inside a field
  become spaces. `tasks`, `task add`, `update`, `reschedule`, `move` and `reopen` print it;
  `completed` prefixes it with the completion time.
- `task close` prints `closed <id>`, or `advanced <id> <next due>` for a recurring task, which the API
  moves rather than completes.
- `activity`: `date  event  object_type:object_id  initiator  client  content`. The initiator is
  always the token's owner; the `client` column (the request's User-Agent) is what tells the agent's
  changes from yours.
- `projects`: `id  name  parent_id`; `sections`: `id  project_id  name`;
  `comment add`: `comment_id  task_id`.
- A failure exits 1 and reports `Todoist <METHOD> <path> failed: <status>` followed by the API's error
  text. The token never appears in any output: it is scrubbed from every response before it is read.

## No deletes, by construction

- There is **no generic write**: `@nzyme/openapi-cli`'s `write` command is not registered. Todoist
  deletes through some POST paths too (`/labels/shared/remove`, `/comments/{id}/reactions/remove`), so a
  "POST only" write would not be safe either.
- Every write command reaches only its own fixed endpoint: `POST /api/v1/tasks`,
  `/tasks/{id}`, `/tasks/{id}/move`, `/tasks/{id}/close`, `/tasks/{id}/reopen` and
  `/comments`. `get` sends only GET.
- `get` refuses everything under `/api/v1/templates/` and `/api/v1/backups/`, however the path is
  spelled, with a usage error before any request and without reading the token: a GET of
  `/templates/url` publishes a project as a public file that never expires, and a backup is the whole
  account.
- Ids that go into a path must be letters, digits, `-` and `_`: an id such as
  `x/../../labels/shared/remove` would otherwise normalise into another endpoint.
- Nothing creates a project, section or label, sets an assignee, a reminder or a deadline. A label
  given to `task add --label` or `task update --add-label` must already exist, personal or shared,
  with the exact name: the commands read the account's labels first (`GET /api/v1/labels` and
  `/labels/shared`) and refuse an unknown name with a usage error, writing nothing.

A test asserts the command set and runs every command against a fake API, checking every request
against the allowlist above.

## API notes

- Updating a recurring task with only a date silently drops the recurrence. `task reschedule --date`
  resends the task's current schedule and its language with the new date, which keeps it.
- The free plan keeps about a week of activity; an older range fails with 403. Completed tasks take
  at most a 3-month window; a longer one fails with 400.
- The activity log can lag a few seconds behind a change.

## Refreshing the spec

`bun run schema` downloads `https://developer.todoist.com/openapi.json` into `openapi.json` and formats
it. The URL is not versioned: review the diff.
