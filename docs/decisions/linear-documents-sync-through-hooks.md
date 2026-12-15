# Linear documents sync through Claude Code hooks

## Status

Accepted

## Context

`@nzyme/linear-docs` keeps Linear's documents, and each project's overview, updates and comments, as a
local Markdown folder, so that an agent in Claude Code works on the same text as the people editing in
Linear. It replaces `@nzyme/outline` (`outline-sync-through-hooks.md`) for a product that moved its
documents from Outline to Linear. Six choices shaped it: whether to mirror at all, what process runs
the sync and when it pushes, how a change in Linear is found, how often everything is read, where a
file goes, and what the folder is allowed to change in Linear.

> **Checked 2026-12-15** (measured, `claude -p --output-format json`, the same one-sentence update of
> an 8 KB document): editing the mirrored file took 3 turns, 321 output tokens, 66k input tokens,
> $0.14; through Linear's API it took 4 turns, 919 output tokens, 88k input tokens, $0.16. The API run
> did not write the whole body as output: it saved the fetched JSON to a file and patched it with a
> script. Editing files is only slightly cheaper per edit.

> **Checked 2026-12-14** (live, on private test documents): a document's `updatedAt` stayed unchanged
> after `documentUpdate` with new `content`, with an unchanged `title`, and with a changed
> `sortOrder`; it moved on a real title change, on setting `color` and on clearing it again; an edit
> typed in Linear's editor moved it, with `updatedBy` the person who typed. Neither the colour nor the
> title change showed in the document's history in Linear. Not checked: whether a subscriber is
> notified of the colour change.

> **Checked 2026-12-14** in Linear's public schema: `DocumentCreateInput` takes one of `cycleId`,
> `initiativeId`, `issueId`, `parentOrganizationId` (the workspace), `personalUserId`, `projectId`,
> `releaseId`, `teamId` — "Cannot be combined with another parent resource" — and a page "is always in
> the same container as its parent document". `documentUpdate` replaces the whole body.

## Options Considered

Mirror or not:

- **The agent reads and writes through Linear's API or a CLI.** Trade-off: nothing to sync, but no
  search across every document, and every edit needs knowledge of the API.
- **A local mirror.** Trade-off: a sync to build and run, for grep across every document and an edit
  that is a plain file edit.

Process model, carried over from the Outline sync: a launchd daemon was rejected again, as a process to
install, supervise and debug on non-technical users' machines for a folder nobody reads while Claude
Code is closed. Hooks only, on Bun.

When local edits go to Linear:

- **An explicit push command.** Rejected: the agent can forget it.
- **At `Stop` only, as the Outline sync does.** Trade-off: a turn-long window for a concurrent edit,
  and a failed push reaches the agent after it has moved on.
- **From `PostToolUse` on `Edit` and `Write`, with a sweep at `Stop`.** Trade-off: one more hook run per
  edit.

How a change in Linear is told:

- **By `updatedAt`.** Rejected: it does not move when the text changes through the API, so another
  person's agent's edit would be invisible, and a push would overwrite it.
- **By the text, with `updatedAt` forced to move after every push.** Trade-off: two extra writes per
  push. Forcing it with a title changed and changed back was rejected: visible for a moment under a
  wrong title.
- **Linear's own sync engine.** Rejected: not a public API.

How often every body is read:

- **A full pass with every body on each prompt, at most every five minutes.** Rejected: traffic grows
  with every document (meeting transcripts are about 40 KB each), on every prompt of every person.
- **A full pass only at session start, and an incremental pull by `updatedAt` on a prompt.** Trade-off:
  an archived or no longer visible record leaves the folder only at the next session start.

Layout:

- **A fixed set of folders.** Rejected: a document anywhere else is silently missing.
- **A path computed from the record's container in Linear.** Trade-off: more folders, most with one
  short file.

Structure changes:

- **A deleted file archives its document, with a guard against mass deletion, as the Outline sync
  does.** Rejected: implicit, and the guard exists only because deletion is.
- **Only text and new documents travel; delete, move and share happen in Linear.**

## Decision

- **A mirror.** Everything in Linear the agent reads is a Markdown file in `documents/` of the repo's
  main checkout, shared by its worktrees. The agent changes existing text — a document, a project's
  overview — only by editing its file. A project comment or update is always new text, so it goes
  through a command (`docs comment`, `docs update`), and the mirrored `updates.md` and `comments.md` are
  read-only. What the mirror buys is search across every document and an edit that needs no API; the
  token saving per edit is small (the 2026-12-15 measurement).
- **Hooks only, on Bun.** SessionStart, UserPromptSubmit, PostToolUse, Stop and SessionEnd, each with a
  60 s timeout and a run kept within 40 s. Nothing syncs while Claude Code is closed.
- **Push from `PostToolUse`.** The hook sends the file an `Edit` or `Write` just changed, so the window
  for a concurrent edit is seconds and a failed push is told to the agent in the same turn. `Stop`
  sends whatever else changed (a file written from Bash, or by hand). A document changed in Linear
  since the file last agreed with it is merged first with `git merge-file` against the stored base, as
  in the Outline sync; an overlap leaves conflict markers and sends nothing until the agent resolves it.
- **Change detection by text, and the colour blink.** A push compares Linear's current text with the
  text it last agreed on, never `updatedAt`, so it never overwrites an edit made in Linear. After
  sending a document's text, it sets the document's icon colour to another value and back, which moves
  `updatedAt` without a trace in the document's history, so other people's incremental pulls see the
  change. A failed blink leaves the text sent; others get it at their next session start.
- **Full pass only at session start.** The session-start pull lists every record and fetches every
  body; only it removes the files of records missing from a complete listing. A prompt pulls at most
  once a minute and asks only for records whose `updatedAt` is after the last pull's (less a 10-minute
  overlap). A rate-limited request is not retried: it is told like an unreachable Linear, and the next
  hook tries again.
- **Container-derived layout.** A file's path is a function of its record's single container:
  `private/`, `shared-with-me/<person>/`, `workspace/`, `teams/`, `projects/`, `initiatives/`,
  `issues/`, `cycles/`, `releases/`, and `other/` for a kind the sync does not know. A page sits in a
  folder named like its parent's file. A file is tied to its record by the `linear:` id in its
  frontmatter, never by its path; a generated `documents/INDEX.md` maps every file to its title, place
  and URL.
- **Structure changes only in Linear.** The sync carries text and creates a document for a new file;
  it never deletes, moves or shares. A file deleted or moved locally comes back on the next pull; a
  document archived, moved or renamed in Linear is removed, moved or renamed locally.
- **Sign-in and state.** The product's Linear sign-in from `@nzyme/linear` (OAuth with PKCE, tokens in
  a `secrets` store, refreshed under Linear's token rotation); no per-user API keys. State lives in
  `<git-common-dir>/linear-docs/`, so every worktree of a clone shares one sync and git never tracks it.

## Consequences

- Nothing syncs while Claude Code is closed, and nothing is pulled in the middle of a turn; another
  person's edit arrives at the next prompt, within a minute of it.
- A record archived in Linear or no longer visible leaves the folder only at the next session start.
- Every push writes the document twice more for the colour blink. Whether a subscriber is notified of
  it is not known yet.
- A file deleted or moved by accident never reaches Linear; deleting, moving or sharing is a step in
  Linear.
- A file's form may change after a push, as Linear normalises Markdown; the stored base absorbs it.
- Revisit if Linear starts moving `updatedAt` on an API text change (the blink can go), offers a public
  change feed, or if partners need sync with Claude Code closed.
