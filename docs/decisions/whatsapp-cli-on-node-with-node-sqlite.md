# WhatsApp CLI on Node with node:sqlite

## Status

Accepted

## Context

`@nzyme/whatsapp-cli` replaces a Python script in the `whatsapp` Claude Code plugin, which any repository may
enable. The plugin runs the reader as `npx -y @nzyme/whatsapp-cli …`, so the binary must run where only Node is
installed. Every other nzyme binary starts with `#!/usr/bin/env bun` (`packages/gmail-cli/bin/gmail.js`), so `npx` of
them fails without Bun.

The reader opens the desktop app's `ChatStorage.sqlite` read-only and must see the write-ahead log, which holds the
messages of the last minutes while the app runs. The same code also runs in-process under Bun, in packages such as
`@nzyme/assistant`, and in this repository's `bun:test` suite.

> **Checked 2026-12-12:** `new DatabaseSync(path, { readOnly: true })` from `node:sqlite` read a row that a second
> connection had left in the WAL (`wal_autocheckpoint = 0`) on Node v26.13.1 and on Bun 1.4.5, which implements
> `node:sqlite` too. On the real database both runtimes counted the same chats, and a `CREATE TABLE` was refused
> with "attempt to write a readonly database".
>
> **Checked 2026-12-12:** importing `node:sqlite` on Node v23.11.1 prints `ExperimentalWarning: SQLite is an
> experimental feature`; the built binary on that Node printed nothing on stderr, because the module is imported
> only once `initialize()` (`patchNodeWarnings()`) has run. `node:sqlite` needs no flag from Node 22.13 and 23.4.

## Options Considered

- **`node:sqlite`.** Built into Node ≥ 22.13 and into Bun; no dependency, nothing to compile. Trade-off: older Node
  cannot run the binary.
- **`better-sqlite3`.** Any Node. Trade-off: a native module, compiled or downloaded per platform at install, which
  makes `npx` slow or failing on a machine without a matching prebuild; it does not load under Bun.
- **`bun:sqlite` behind a driver interface with a Node driver beside it.** Trade-off: two drivers to keep equal for a
  tool whose binary needs only one.

## Decision

`node:sqlite`, loaded lazily inside `openWhatsAppDatabase()`, and a binary with `#!/usr/bin/env node`. The package's
shipped code uses only `node:*` modules and `@nzyme/cli-core`, never a Bun API; `runsOnNode.test.ts` scans the
sources for one. `engines.node` is `>=22.13`, and an older Node gets a `WhatsAppDatabaseError` with the code
`unsupportedRuntime` naming the version to install.

## Consequences

- `npx -y @nzyme/whatsapp-cli` works wherever Node 22.13+ is, `bunx` too.
- The binary runs on Node while the repository's tests run it on Bun, so a Node-only regression in a dependency
  (`@nzyme/cli-core` and below) is caught by no test; the source scan covers only this package.
- The other agent CLIs stay on Bun; moving one to Node is the same change if it is ever wanted.
