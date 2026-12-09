# Standalone Gmail binary with a project config file

## Status

Accepted

## Context

`@nzyme/gmail-cli` was usable only through a product CLI (`product-clis-over-nzyme-plugins.md`). That CLI
supplies a secret store for the refresh tokens, a `GoogleClientProvider` and a declared token secret. A
Claude Code skill that gives an agent Gmail in any repository cannot assume that CLI exists, so the
package needs a binary that runs on its own (`bunx @nzyme/gmail-cli`).

The binary must decide two things a product CLI decides in code: where its settings come from, and where
the tokens are kept.

- Settings differ per project. One repo works on a company mailbox with its label rules, another on a
  personal one, and either may use its own Google Cloud client.
- A refresh token acts as its owner, so it never goes into a file
  (`google-clis-on-official-sdks-with-tokens-in-secret-stores.md`).
- A refresh is accepted only with the client that issued the token, and the stored token does not record
  that client.

> **Checked 2026-12-09:** `bunx @playwright/test --version` ran that package's single bin `playwright`, so
> `bunx @nzyme/gmail-cli` runs a bin named `gmail`.

## Options Considered

- **A per-user file** (`~/.config/gmail-cli/config.json`), with a variable pointing elsewhere per project.
  One place to set up. Trade-off: the per-project settings go somewhere else, or every repo needs the
  variable.
- **A per-user file merged with a project file.** Client per user, rules per project. Trade-off: merge
  rules, and two files to debug.
- **One project file, `.gmail-cli.json`, found from the working directory upwards**, with
  `GMAIL_CLI_CONFIG` naming another file. Trade-off: each project repeats the client id and secret.

For the tokens:

- **One fixed keychain scope.** Every project sees every sign-in. Trade-off: a project with another
  client would refresh a token with the wrong client.
- **A scope per client id** (`gmail-cli/<clientId>`). Trade-off: changing the client means signing in
  again.

## Decision

The user chose one project file and no per-user file. Tokens go to the keychain store of `@nzyme/secrets`
in a scope per client id. The binary registers `defineGmailCommands` with an empty prefix, so the commands
read `gmail search`, not `gmail gmail search`.

The file is read at startup, because label views appear in `search --help`. A missing or malformed file
does not stop `--help` or `--version`: its `UsageError` is thrown by the first command that needs the
store or the client.

## Consequences

- Any repository gets Gmail with a `.gmail-cli.json` and `bunx @nzyme/gmail-cli`, with no CLI of its
  own.
- A product CLI and the binary keep separate sign-ins: they use different stores.
- The client secret sits in a project file. A Desktop client's secret is not confidential in Google's
  model; whether to commit it is the project's call.
- `gdrive-cli` can get a binary the same way.
