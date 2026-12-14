# @nzyme/linear-docs

A two-way sync of Linear documents and project overviews with a local Markdown folder, run from Claude Code hooks, so an agent reads and edits them as files. Private: it signs in through `@nzyme/linear`.

## Setup

1. Register the commands in the product CLI, with the product's Linear sign-in (`defineLinearAuth`, the `write` scope):

   ```ts
   import { defineLinearDocsCommands } from '@nzyme/linear-docs/commands/defineLinearDocsCommands.js';

   await execute({
       name: 'cli',
       commands: defineLinearDocsCommands({ auth: LinearUserTokenService, commandHint: 'bun docs' }),
   });
   ```

2. Add the hooks to `.claude/settings.json`, replacing `cli` with the product CLI. Every hook has a 60 s timeout, and a run keeps within 40 s:

   ```json
   {
       "hooks": {
           "SessionStart": [{ "hooks": [{ "type": "command", "command": "cli docs hook session-start", "timeout": 60 }] }],
           "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "cli docs hook prompt", "timeout": 60 }] }],
           "PostToolUse": [
               { "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "cli docs hook post-tool-use", "timeout": 60 }] }
           ],
           "Stop": [{ "hooks": [{ "type": "command", "command": "cli docs hook stop", "timeout": 60 }] }],
           "SessionEnd": [{ "hooks": [{ "type": "command", "command": "cli docs hook session-end", "timeout": 60 }] }]
       }
   }
   ```

3. Each person signs in with the product's Linear sign-in command, then runs `cli docs pull` once. The first run adds `/documents` to the clone's `.git/info/exclude`, so private documents are never committed.

## How it works for the agent

The documents live in the repo's main checkout, in `documents/`, shared by every worktree; the state is in `<git-common-dir>/linear-docs/`. A file's path is computed from where its record lives in Linear:

|Linear place|Folder|
|-|-|
|the person's private documents|`private/`|
|another person's, shared with them|`shared-with-me/<person>/`|
|the workspace|`workspace/`|
|a team, project, initiative|`teams/<key>/`, `projects/<project>/`, `initiatives/<initiative>/`|
|an issue, cycle, release|`issues/<identifier>/`, `cycles/<team key>-<number>/`, `releases/<release>/`|
|a kind the sync does not know|`other/`|

- A document is `<slug of its title>.md`; its pages are in the folder of the same name next to it. Of two with one name, the older keeps it and the newer gets `-2`.
- Every project folder holds `overview.md` (the project's overview, its `linear:` id the project's), and the read-only `updates.md` (its updates, newest first) and `comments.md` (comments on the project, its log, oldest first).
- `documents/INDEX.md` lists every file with its title, kind, place in Linear and URL; it is regenerated on every pull. Links in the text stay Linear URLs: look one up there to find its file.

A file is tied to its record by the id in its frontmatter, never by its path:

```md
---
linear: 3f2c9a4e-…
---

# Offer for the clinic

Text…
```

- Other frontmatter keys (an `outline:` id kept from the Outline sync) stay in the file and are never sent.
- Linear normalises Markdown (`__bold__` becomes `**bold**`, table rules shrink, trailing newlines go), so a file may change in form right after a push; the hook tells the agent to re-read it.

What the sync does:

- A new file in a folder that names a container (`private/`, `workspace/`, a team or project folder…) is created there, as a page when it sits in a document's folder. Its title is the `# ` heading, else the file name. Its id is written into the file before Linear is asked, so a retried create never makes a second document.
- An edited file is sent at once by `post-tool-use`; whatever else changed goes at `stop`. An edited `overview.md` replaces the project's overview; its heading stays the project's name, as a project is renamed only in Linear.
- A document or overview changed in Linear since the file last agreed with it is merged first (`git merge-file` against the stored base). Edits to different paragraphs combine; edits to the same one leave `<<<<<<< local` … `>>>>>>> Linear (<name>)` markers, and the file is not sent until the agent removes them.
- The sync never deletes, moves or shares anything in Linear. A file deleted, moved or renamed locally comes back on the next pull; a document renamed, moved or archived in Linear is renamed, moved or removed locally. A file with unsent edits keeps its place and its text until they are sent.
- Not sent, and told to the agent: an empty text (Linear ignores one), conflict markers, an unknown or duplicated `linear:` id, a new file in a folder that names no container, and any edit to `updates.md` or `comments.md`.

New text on a project is never written into a file, as it is always new: it goes through a command. A project is named by its folder under `documents/projects/`, its id or its Linear URL; the text (Markdown) is the last argument, or stdin when it is left out.

- `docs comment <project> [text]` adds a comment on the project, an entry of its log; the next pull shows it in `comments.md`.
- `docs update <project> --health <onTrack|atRisk|offTrack> [--status <started|paused|completed|canceled>] [text]` posts a project update with its health and, when given, moves the project to a status. Only the project's lead may, and never on a project labelled `Perpetual`: anything else is refused before Linear is written to.

Cadence:

- Session start: the full pull, then the push. Prompt: the incremental pull, then the push, at most once a minute. Post-tool-use: the one edited file, never a pull, and skipped while another run holds the lock (the stop sends it). Stop and session end: the push.
- The full pull lists every document, project, update and comment and fetches every body. The incremental pull asks only for records whose `updatedAt` is after the latest one the last pull saw (less a 10-minute overlap) and fetches only those whose `updatedAt` differs from the one the state keeps; a project with a new or changed update or comment has its file regenerated.
- Linear moves a document's `updatedAt` when a person edits it in Linear's editor, but not when its text changes through the API. So after sending a document's text the push sets its icon colour to another one and back, which moves `updatedAt` and leaves no trace in its history; if that fails, the text still counts as sent, and other people's mirrors get it at their next session start. A project's `updatedAt` moves with its overview. A push tells a change in Linear by comparing the text itself, never `updatedAt`, so it never overwrites an edit made in Linear.
- Only the full pull removes the files of records missing from its complete listing; a failed listing removes nothing.
- A missing sign-in, an unreachable Linear and other failures are told to the agent once per session. A rate-limited request is not retried: it is told like an unreachable Linear, and the next hook tries again. Each request has a timeout. `hook` always exits 0.

## From a program

A program that adds documents (an import) and must know they reached Linear calls the library instead of leaving the file for the hooks:

- `addDocument({ backend, workspace, folder, title, text, extra, lockTimeoutMs })` (`sync/addDocument.js`) writes a new file into `folder` (a container's or a page folder, e.g. `workspace/meetings`) with a generated `linear:` id recorded before the write, then sends it. `extra` frontmatter keys stay local. A folder that names no place throws `UnknownFolderError` before anything is written.
- `pushDocument({ backend, workspace, path, lockTimeoutMs })` (`sync/pushDocument.js`) sends one file, waiting for the sync lock; a file whose create failed is retried under its id.

Both return `inLinear` with the document's listing once Linear has it, and a `reason` when the text was not sent; both throw `LinearDocsBusyError` when another run keeps the lock.

## Backend

The engine talks to Linear through `LinearDocsBackend`. `createGraphqlBackend` implements it over Linear's GraphQL API; `fakeLinear()` is an in-memory Linear for tests, with per-person visibility, archive, Markdown normalisation and injected failures. `scripts/liveCheck.ts` runs the sync against the real API with a product's sign-in: it creates a private document and a page, edits, merges a concurrent edit, archives, and deletes everything it created. Given a project, it also edits the overview and puts it back, comments and deletes the comment, and checks that `docs update` is refused there before any write; it never posts a project update, as one notifies.
