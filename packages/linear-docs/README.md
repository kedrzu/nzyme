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
- Every project folder holds `overview.md` (the project's overview), and the read-only `updates.md` (its updates, newest first) and `comments.md` (comments on the project, oldest first).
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
- An edited file is sent at once by `post-tool-use`; whatever else changed goes at `stop`.
- A document changed in Linear since the file last agreed with it is merged first (`git merge-file` against the stored base). Edits to different paragraphs combine; edits to the same one leave `<<<<<<< local` … `>>>>>>> Linear (<name>)` markers, and the file is not sent until the agent removes them.
- The sync never deletes, moves or shares anything in Linear. A file deleted, moved or renamed locally comes back on the next pull; a document renamed, moved or archived in Linear is renamed, moved or removed locally. A file with unsent edits keeps its place and its text until they are sent.
- Not sent, and told to the agent: an empty text (Linear ignores one), conflict markers, an unknown or duplicated `linear:` id, a new file in a folder that names no container, any edit to `updates.md` or `comments.md`, and, for now, an edit to `overview.md`.

Cadence:

- Session start: a full pass (pull, then push). Prompt: an incremental pull at most once a minute and a full pass every 15 minutes, then the push. Post-tool-use: the one edited file, never a pull, and skipped while another run holds the lock (the stop sends it). Stop and session end: the push.
- Linear's `updatedAt` moves with a document's title or place but not with its text, so the incremental pull (records with `updatedAt` after the last one seen) catches new, renamed and moved documents, project changes and new updates and comments; a text edited in Linear arrives with the next full pass, which fetches every body. A push compares the text itself, so it never overwrites an edit made in Linear.
- Only a full pass, whose listing is complete, removes files; a failed listing removes nothing.
- A missing sign-in, an unreachable Linear and other failures are told to the agent once per session; a rate-limited request is retried with backoff within the hook's budget. `hook` always exits 0.

## Backend

The engine talks to Linear through `LinearDocsBackend`. `createGraphqlBackend` implements it over Linear's GraphQL API; `fakeLinear()` is an in-memory Linear for tests, with per-person visibility, archive, Markdown normalisation and injected failures. `scripts/liveCheck.ts` runs the sync against the real API with a product's sign-in: it creates a private document and a page, edits, merges a concurrent edit, archives, and trashes everything it created.
