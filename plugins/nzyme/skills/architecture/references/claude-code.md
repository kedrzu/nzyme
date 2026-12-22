# Claude Code

Everything an agent needs is committed: the settings that enable the plugins and keep the context
lean, the nzyme skills at the pinned commit, the repo's own skills and a thin `CLAUDE.md`. A fresh
clone or a new worktree behaves the same for every agent, with no per-machine setup beyond
`zsh setup.sh`.

## Reference state

- **`.claude/.gitignore`** — `assets/claude-gitignore.tmpl`: personal settings and agent worktrees.
- **`.claude/settings.json`** — `assets/claude-settings.json.tmpl`, nzyme's own committed settings
  (`../../../../.claude/settings.json`) adapted to the product's scripts. Each part:
  - `$schema` — completion and validation in the editor.
  - `permissions.allow` — the root scripts (`assets/package.json.tmpl`), bun tooling, the setup
    scripts, everyday git subcommands, `gh`, read-only shell utilities and the core tools.
    `Bash(bun nzyme:*)` matters most: the `verify` skill wraps every check in `bun nzyme quiet-run`,
    and without it each check prompts. `git push` is deliberately absent, so a push asks.
  - `permissions.deny` — tools that let an agent act outside the session or unattended (scheduled
    wake-ups, cron jobs, push notifications) and tools the workflow never uses. A denied tool also
    leaves the context.
  - `disableBundledSkills: true` — removes the skills and workflows bundled with Claude Code. They
    fill every session's skill list, and some compete with the repo's contracts (a bundled review
    against `/dev:review-and-fix`). Plugin skills and `.claude/skills/` are unaffected.
  - `disableWorkflows: true` — removes dynamic workflows and the bundled workflow commands; the `dev`
    plugin is the pipeline.
  - `disableArtifact: true` — removes the Artifact tool, which publishes session output as a page on
    claude.ai. Unused here, it only costs context.
  - `autoMemoryEnabled: false` — no automatic memory notes in `~/.claude/projects/<project>/memory/`.
    They are shared across worktrees and loaded into later sessions, so behaviour would depend on
    unreviewed, uncommitted notes. What should persist goes to `CLAUDE.md`, a skill or
    `ARCHITECTURE.md`.
  - `agentPushNotifEnabled: false` — no proactive push notifications to a phone over Remote Control;
    with several agents in parallel worktrees they are noise.
  - `extraKnownMarketplaces.kedrzu-skills` (GitHub `kedrzu/skills`, auto-updated) and
    `enabledPlugins` — the plugin set in "Plugins" below.
- **`.claude/git.json`** — written by `git:setup` (`SKILL.md`, Finish), because it follows from whether
  the main line takes direct pushes: `protectedBranches` lists it when it takes only PRs, plus a
  production branch (e.g. `release`) if the repo has one. The `git` plugin's hook refuses an agent's
  push to a listed branch; with no file every branch is pushable.
- **`.claude/skills/nzyme`** — a committed symlink to `../../nzyme/plugins/nzyme`:

  ```sh
  ln -s ../../nzyme/plugins/nzyme .claude/skills/nzyme
  ```

  The plugin holds only `architecture`, which then loads from the submodule and matches the nzyme
  commit the repo pins (`docs/submodule-setup.md#agents`); a marketplace copy would follow nzyme `main`, not the
  pin.
- **`.claude/skills/verify/`, `.claude/skills/git-workflow/`** — the `dev` plugin's contracts,
  written by following `dev:setup` and `git:setup` (`SKILL.md`, Finish). `verify` runs the default
  test scripts in its scoped checks and their `:full` variants in its full protocol
  (`references/affected-tests.md`). One skill per area, each
  inlining its practice document: `references/repo-skills.md`.
- **`CLAUDE.md`** — `assets/CLAUDE.md.tmpl`. nzyme's own section skeleton, adapted to a product:

  - architecture in a paragraph pointing at `ARCHITECTURE.md`, `nzyme/CLAUDE.md` for work inside
    `nzyme/`, the code map and the generated files;
  - essential commands and quiet-run;
  - verification and the dev pipeline: pointers to `verify` and `git-workflow`, the repo skills
    every task reads, ADRs in `docs/decisions/<title-slug>.md`;
  - TypeScript rules, Git, Diagnosing failures, Writing style, Agent tool use.

  Those last five are shared with nzyme's `CLAUDE.md` (`../../../../CLAUDE.md`), word for word, except
  that Git leaves the commit style to `git-workflow`. The file stays a hub: detail lives in the skills
  and `ARCHITECTURE.md`. It never lists the skills: the agent already sees every model-invocable
  skill's name and description from its frontmatter, so a list duplicates that and drifts. A
  skill is named in `CLAUDE.md` only where a rule routes to it ("every task reads the
  `code-conventions` skill").
- **Local files** — `CLAUDE.local.md` (personal instructions, e.g. a reply language) and
  `.claude/settings.local.json` (personal grants, MCP servers) are gitignored, the first in the root
  `.gitignore`, the second with `worktrees/` in `.claude/.gitignore` (`assets/claude-gitignore.tmpl`),
  and copied into each new worktree by `setup.sh` (`references/setup-scripts.md`). The chat language is the
  person's and never sets the language of what is committed — code, names, docs, commit messages and PRs
  follow the repository language (English unless the project says otherwise); never write "reply in X" or
  "commit messages in X" into a committed `CLAUDE.md` because the owner chats in X.
- **`.mcp.json`** — none by default; a product adds its own servers and enables them with
  `enabledMcpjsonServers`. The browser is not an MCP server: it comes from the `browser` plugin.

## Plugins

Plugins are committed in `enabledPlugins`, so every clone and worktree enables the same set. Enabling
is not installing: Claude Code records a project-scope install against the checkout's absolute path,
so `setup.sh` installs them in every checkout through `nzyme/scripts/claude-plugins.sh`
(`references/setup-scripts.md`). Each one adds skills, commands or hooks to every session, so a project enables what it uses and nothing more.

**Always** — `assets/claude-settings.json.tmpl`:

|Plugin|Marketplace|What the repo gets|
|-|-|-|
|`dev`|`kedrzu-skills`|the pipeline (`/dev:fix` … `/dev:deliver`, `/dev:design`, `/dev:review-and-fix`), `/dev:setup`|
|`git`|`kedrzu-skills`|conflict resolution, stash safety, `/git:setup`, the protected-branch hook|
|`guardrails`|`kedrzu-skills`|hooks that refuse dangerous commands and say what to do instead|
|`skill-improve`|`kedrzu-skills`|revising the repo's own skills from transcript evidence|
|`web-search`|`kedrzu-skills`|the research protocol every skill that searches relies on|
|`browser`|`kedrzu-skills`|the browser skill (agent-browser CLI): checking a page, story debugging, real websites through flaneur|
|`handoff`|`kedrzu-skills`|handing work to a fresh Paseo agent with a pointer summary|
|`retro`|`kedrzu-skills`|retrospectives on how agents worked in this repo|
|`claude-md-management`|`claude-plugins-official`|auditing and updating `CLAUDE.md`|
|`skill-creator`|`claude-plugins-official`|writing and evaluating the repo's own skills|

**`nzyme`** — not in `enabledPlugins`: it loads through the `.claude/skills/nzyme` symlink and holds
only `architecture`. Practice reaches agents through the repo's own skills
(`references/repo-skills.md`).

A skill can still lose its description: past the skill listing's budget (1% of the context window)
Claude Code keeps the name and silently drops descriptions, the least used first. After adding skills,
ask a fresh `claude -p` which skills have no description; if any of the repo's own do, set
`skillListingBudgetFraction` in `.claude/settings.json` to the lowest value that fits.

**When the repo uses it** — added with the element or integration that needs it, and recorded in
`ARCHITECTURE.md`:

|Plugin|Marketplace|When|
|-|-|-|
|`naming`|`kedrzu-skills`|the product or app has no name yet|
|`supabase`, `cloudflare`, `stripe`, `sentry`, `figma`, `linear`|`claude-plugins-official`|the repo uses that service; its MCP or skills replace guessing at the API|

**Never in a project** — personal tools belong in the user's own `~/.claude/settings.json`: `gmail-mcp`,
`gdrive-mcp`, `whatsapp`, `telegram`, `shopping-research`, `wait-what` (`kedrzu-skills`).
`secrets` (`kedrzu-skills`) is not one of them but stays out too: the repo's `secrets` skill and
`bun secrets set --prompt` put every credential in the repo's store.

**New plugins.** The marketplaces grow. On every run, list `kedrzu-skills` — the local copy at
`~/.claude/plugins/marketplaces/kedrzu-skills/.claude-plugin/marketplace.json`, or
`gh api repos/kedrzu/skills/contents/.claude-plugin/marketplace.json --jq .content | base64 -d` —
and show the user every plugin none of the lists above classifies, with its description and a
recommendation. What they decide is recorded in `ARCHITECTURE.md`; a plugin no longer in the
marketplace is a difference (remove it from `enabledPlugins`).

## Placeholders

- `CLAUDE.md`: `{{summary — …}}` from `ARCHITECTURE.md`'s opening, or ask.
- `settings.json`: the allow list follows the root `package.json`. An element that adds a script adds
  its allow (`Bash(bun run e2e:*)`, `Bash(bun run storybook:*)`, a database script).

## Compare

Compare against the reference state above; whatever the repo has that it does not describe, and
whatever it describes that the repo lacks, is a difference.

- `settings.json`: key-wise. Repo-only allows and settings stay, and so do plugins the repo chose
  (recorded in `ARCHITECTURE.md`, or from the "when the repo uses it" list). Every disable flag, deny
  entry, "always" plugin and `Bash(bun nzyme:*)` is present; no personal plugin ("never in a
  project") is. `allow` holds no `Bash(*)`: it would grant everything the deny list and the guardrails
  exist to stop.
- `setup.sh` runs `bash nzyme/scripts/claude-plugins.sh` (`references/setup-scripts.md`, "Compare"),
  checked with this element too: a repo that enables plugins but does not install them has none in
  any checkout.
- nzyme's skills load only through the `.claude/skills/nzyme` symlink, never as a marketplace plugin:
  a marketplace install of the same plugin wins over the symlinked copy, so the skills would follow
  nzyme `main` instead of the pin. Plugins the repo loads through committed symlinks into another
  submodule stay as they are.
- Repo skills (`references/repo-skills.md`): one per area in play, each ending by inlining
  `nzyme/docs/practice/<area>.md`, and every skill reference in the repo names one that exists.
  `skillListingBudgetFraction` is set only when a fresh `claude -p` does not show every description
  at the default.
- `.claude/git.json`: not compared here. A repo without it may simply push to `main`; `git:setup`
  decides.
- `CLAUDE.md`: by heading section. The repo's own sections (language rules, a standing authorization
  for commits and PRs in worktrees, gotchas) stay. A shared section that differs from nzyme's text at
  the pinned commit is shown with nzyme's version. It lists no skills: the session's skill list
  already does.
- The agent file is `CLAUDE.md` — Claude Code does not read `AGENTS.md`; an `AGENTS.md` other agents
  still need is a one-line pointer to it.
- `.claude/settings.local.json` and `CLAUDE.local.md` are ignored, never tracked.

## Proposing a `CLAUDE.md` change

From any element, check the change first against the "Update Guidelines" in `SKILL.md` and against
`references/update-guidelines.md`, both in
`~/.claude/plugins/marketplaces/claude-plugins-official/plugins/claude-md-management/skills/claude-md-improver/`.
Read only those: that skill's full workflow also audits `nzyme/CLAUDE.md` and scores every file, and
step 4 of the apply protocol already shows the diff with its reason.

They judge the repo's own sections and the filled placeholders. The sections shared with nzyme stay
word for word, so a problem found in one is fixed in nzyme's `CLAUDE.md`, not in the product's. The
local file here is `CLAUDE.local.md`, whatever name that skill uses. If the files are not there, say
so in the report and carry on.
