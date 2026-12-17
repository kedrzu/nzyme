# @nzyme/gmail-cli

Gmail commands for agents: search and read threads as Markdown, Markdown drafts with attachments,
label rules, and opt-in filters that add and remove labels or move mail to the Trash. An agent calls a CLI command, so no tool schema sits in its context in every session. No
command sends mail or permanently deletes anything; moving to the Trash and marking as spam are allowed,
because both are recoverable.

Sign-in, token storage and the Google Cloud app are in [`@nzyme/google-auth`](../google-auth). Why the
package is built this way: `docs/decisions/google-clis-on-official-sdks-with-tokens-in-secret-stores.md`.

## Installation

```bash
bun add @nzyme/gmail-cli @nzyme/cli-core
```

## Standalone binary

A repo with no CLI of its own runs the commands through the `gmail` binary, under Bun:

```bash
bunx @nzyme/gmail-cli search "is:unread"   # anywhere
bun add -d @nzyme/gmail-cli                # or install it, then:
bun gmail search "is:unread"
```

The commands are the ones [below](#commands), without the `gmail` prefix of a product CLI: `gmail auth`,
`gmail search`, `gmail thread <id>`.

### `.gmail-cli.json`

The binary reads the nearest `.gmail-cli.json` from the working directory upwards, normally the one at the
project root. `GMAIL_CLI_CONFIG=<path>` names another file instead. There is no per-user file: each
project chooses its client, accounts and labels.

```json
{
    "clientId": "123-abc.apps.googleusercontent.com",
    "clientSecret": "GOCSPX-…",
    "accounts": ["*@acme.com"],
    "labels": { "groups": { "status": ["AI/Done", "AI/Triage"] }, "views": { "todo": "-label:AI/Done" } },
    "reply": { "locale": "pl", "timeZone": "Europe/Warsaw" }
}
```

|Key|Meaning|
|-|-|
|`clientId`, `clientSecret`|Required. The Desktop-app OAuth client ([`@nzyme/google-auth`](../google-auth#the-google-cloud-app))|
|`accounts`|Optional, as the [`auth.accounts` option](../google-auth#options): every signed-in account when unset|
|`labels`|Optional [label rules](#label-rules)|
|`reply`|Optional, as the [`reply` option](#options)|
|`filters`|Optional, as the [`filters` option](#options)|

An unknown key is an error, so a misspelt rule is not silently dropped. `--help` and `--version` work without
the file; every other command fails naming the directories searched or the problem in the file.

A Desktop client's secret is not confidential in Google's model, so the file may be committed when the
team shares one client; gitignore it otherwise.

### Tokens

Refresh tokens are kept in the OS keychain (`Bun.secrets`: the macOS Keychain, libsecret on Linux, the
Windows Credential Manager), in the scope `gmail-cli/<clientId>`. Projects with the same client share their
sign-ins, and a token is never refreshed with a client that did not issue it. **The user runs `gmail auth`,
not the agent.**

## Register

Spread the commands into the product CLI's `execute` (its `packages/cli`,
`docs/decisions/product-clis-over-nzyme-plugins.md`):

```ts
// packages/cli/src/cli.ts
import { execute } from '@nzyme/cli-core/execute.js';
import { defineGmailCommands } from '@nzyme/gmail-cli/defineGmailCommands.js';

import { AppGoogleClients } from '@acme/app/AppGoogleClients.js';
import { PersonalStore } from '@acme/secrets/PersonalStore.js';
import { GMAIL_TOKENS } from '@acme/secrets/secrets.js';

await execute({
    name: 'acme',
    commands: [
        // ...the product's other commands
        ...defineGmailCommands({
            auth: {
                store: PersonalStore,
                tokens: GMAIL_TOKENS,
                client: AppGoogleClients,
                accounts: ['*@acme.com'],
            },
            labels: {
                groups: { status: ['AI/Done', 'AI/Triage'], priority: ['P/0', 'P/1', 'P/2'] },
                require: [{ when: 'AI/Done', group: 'priority' }],
                archiveMarkers: ['Outdated', 'Junk'],
                views: { unprocessed: '-label:AI/Done -label:AI/Triage' },
            },
        }),
    ],
});
```

`defineGmailCommands` throws on malformed label rules.

## Read Gmail from your own code

`defineGmailClient` is the client the commands use, as a service: define one with the same sign-in, and a unit that
reads Gmail (a sync, a report) declares it in its `deps`. Per command, as the sign-in is, so resolve it inside a
command. `authorize(account)` returns the Gmail API as the account (the only usable one when `undefined`); its errors
name the sign-in command as the person types it (`acme gmail auth`). The client does not pace calls: a long run of them
(reading a whole mailbox) keeps under Gmail's per-user quota itself.

```ts
import { defineGmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';

export const AcmeGmail = defineGmailClient({ prefix: 'gmail', service: gmailService, auth: defineGoogleAuth(gmailAuth) });

// in a unit: deps: { gmail: AcmeGmail }
const { gmail, call } = await deps.gmail.authorize(undefined);
const labels = await gmail.users.labels.list({ userId: 'me' }, call);
```

Tests point the client at a fake through `GoogleEndpoints` (`@nzyme/google-auth`), as this package's own tests do.

`toGmailMessageSummary(message, labelNames)` (`GmailMessageSummary.js`) turns a `users.messages.get` response in
the `metadata` format, asked with `GMAIL_MESSAGE_SUMMARY_HEADERS`, into a `GmailMessageSummary`: `id`, `threadId`,
`from` and `to` as `{ name, address }`, `subject`, `labels` by name (`labelNames` maps ids to names, from one
`labels.list`) and `receivedAt`. No body, so no further call: what a hook judging mail by its metadata takes.

## Before the first use

1. Create the Google Cloud app, and declare and store `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
   behind your `GoogleClientProvider` ([`@nzyme/google-auth`](../google-auth#the-google-cloud-app)).
2. Declare `GMAIL_TOKENS` in the product's `@<product>/secrets` (`packages/secrets/src/secrets.ts`), and pass
   a per-developer store (the keychain) as `store`, never the shared team store: anyone who reads the
   shared store could act as every mailbox signed in ([why](../google-auth#token-storage)).
3. **The user runs `gmail auth`, not the agent.** It opens a browser; `--no-browser` only prints the URL.
   Users sign in again after moving from the former MCP server: tokens are not migrated.

## Options

|Option|Default|Meaning|
|-|-|-|
|`auth`|required|The `GoogleAuthOptions` of [`@nzyme/google-auth`](../google-auth#options): `store`, `tokens`, `client`, `accounts`|
|`prefix`|`gmail`|The command path prefix, space-separated|
|`labels`|none|Label rules and views, below. Without them labels are free-form|
|`reply`|system|`locale` and `timeZone` of the attribution line of a reply quote (`On Mon, Sep 28, 2026 … wrote:`); `pl` gets the Polish template, any other locale the English one|
|`filters`|`false`|Registers the [filter commands](#filters) and makes `gmail auth` also ask for the `gmail.settings.basic` scope they need|

### Label rules

Four building blocks, enforced by `thread label` and offered by `search`:

- `groups`: mutually exclusive label sets. They change only through `--set group=label` (`group=` clears
  the group); naming a group label in `--add` or `--remove` is rejected. Missing group labels are created
  on first use. A label belongs to at most one group.
- `require`: a thread that carries `when` must also carry one label of `group`. Checked on the resulting
  labels before anything is written.
- `archiveMarkers`: the only way out of INBOX. Adding a marker removes INBOX; removing INBOX without a
  marker on the thread is rejected. Without markers archiving is unrestricted.
- `views`: named Gmail queries; `search --view <name>` ANDs the view with the query.

Group labels and markers are also protected from `labels cleanup`.

## Commands

`--account <email>` selects the account on every command below the first two; it is needed only when
several accounts are usable. `gmail auth` and `gmail accounts` are the shared commands of
[`@nzyme/google-auth`](../google-auth#signing-in).

|Command|Does|
|-|-|
|`gmail search [query]`|Search threads with Gmail syntax; `--view`, `--limit`|
|`gmail thread <id>`|Read a thread as Markdown; `--raw` prints the original bodies|
|`gmail message <id>`|Read one message as Markdown; `--raw`|
|`gmail thread label <id>`|Change labels under the rules: `--add`, `--remove`, `--set`; `--add TRASH` moves the thread to the Trash, `--add SPAM` marks it as spam, `--remove` undoes either|
|`gmail labels list`|List the account's labels|
|`gmail labels create <name>`|Create a label|
|`gmail labels cleanup <prefix>`|Delete the empty labels under a prefix; `--dry-run`|
|`gmail attachment save <messageId> <partId>`|Save an attachment to `~/.cache/gmail-cli/attachments/<messageId>/`|
|`gmail draft create`|Create a draft from Markdown (`--body-file`, `-` for stdin; `--html`); `--to`, `--cc`, `--bcc`, `--subject`, `--thread`, `--in-reply-to`, `--attach`, `--signature`, `--quote`|
|`gmail draft update <id>`|Change a draft; also `--remove-attachment`|
|`gmail draft list`|List drafts; `--query`, `--thread`, `--limit`|
|`gmail draft get <id>`|Read a draft as Markdown|
|`gmail draft discard <id>`|Move a draft to the Trash|
|`gmail filters list`|List the filters, labels by name; only with [`filters`](#filters)|
|`gmail filters create`|Create a filter that adds and removes labels, or moves mail to the Trash (`--add TRASH`): `--from`, `--query`, `--add`, `--remove`; only with [`filters`](#filters)|
|`gmail filters delete <id>`|Delete a filter; only with [`filters`](#filters)|

### Filters

Off unless the project passes `filters: true` (`"filters": true` in `.gmail-cli.json`). Without it the
commands are not registered and sign-in asks only for `gmail.modify`, so existing accounts keep their
tokens. With it, `gmail auth` also asks for `gmail.settings.basic`. An account signed in before keeps
working for every other command; the filter commands refuse it and name the `gmail auth --login-hint <email>` command that signs it in again.

`filters create` takes `--from`, `--query` (Gmail search syntax, so `to:`, `subject:`, `has:attachment`,
`larger:` and negation go there) or both, ANDed. The action is `--add` and `--remove` label names, as in
`thread label`: `--remove INBOX` archives, `--remove UNREAD` marks as read. Every label must exist; a
missing one is an error that points to `labels create`. An identical filter is
reported as existing, not created again. Gmail applies a filter to new mail only, and the label rules do
not govern filters.

`--add TRASH` makes a filter that moves every future match to the Trash, which keeps it 30 days and which
no command empties. The command's help tells the agent to create one only with the person's explicit
consent; a project's agent instructions should hold it to that. Removing TRASH, SPAM in either direction,
and forwarding are refused.

## Safety limits

- Nothing sends mail and nothing permanently deletes a message, thread or draft, so nothing can empty
  the Trash. The Google SDK could call both, so the guarantee is held by tests: a scan of the sources for
  the forbidden calls, and a recording fake API that fails on a forbidden request.
- Trash and spam are allowed: `thread label <id> --add TRASH` or `--add SPAM`. A thread trashed by
  mistake, or by a prompt injection, is restored from the Trash (Gmail keeps it 30 days) with
  `--remove TRASH`.
- `draft discard` moves a draft to the Trash, and only after checking it carries the `DRAFT` label.
- `labels cleanup` deletes only labels that no message carries.
- Local paths are not sandboxed: the commands run in the agent's own shell, which can read any file it
  could pipe to `--body-file -`. What the CLI does guard is the name Gmail chooses: `attachment save`
  writes under the attachments directory with the file name sanitised, so a name like `../../x` cannot
  escape it.
- A filter only adds and removes labels: there is no forward option; adding TRASH moves mail to the
  Trash (kept 30 days), but removing TRASH and adding or removing SPAM are refused (so no filter keeps
  mail out of the Trash, marks it as spam or keeps it out of Spam), as are SENT, DRAFT and CHAT. Every
  check runs before Gmail is called. `filters.create` has one caller, held by a source scan, and the fake
  API fails on a forwarding, SPAM or TRASH-removing filter and on any other settings write.
  The writes the settings scope (`gmail.settings.basic`) could reach — the vacation auto-reply, which
  sends mail, the send-as addresses and signatures, the IMAP, POP and language settings, and the S/MIME
  and client-side encryption settings, whose key pairs can be destroyed for good — are in the
  forbidden calls the scan looks for. Forwarding settings need a scope the CLI never asks for; a
  forwarding filter is held by the create command, which has no forward option, and by the fake API.
- An account the project's `auth.accounts` excludes is listed as `not allowed` and cannot be used.
