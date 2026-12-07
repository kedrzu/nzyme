# Package updates

Every repo's dependencies move once a week without anyone starting it: a Paseo schedule fires
`/dev:update-packages` (the `dev` plugin) in a fresh worktree. The run batches the bumps, verifies
each batch and lands its PR once CI is green, so nobody has to watch it. What needs the owner's
decision (a deprecated dependency, a hard major) goes into the run report instead.

## Reference state

- **Prerequisite:** the repo has the `verify` and `git-workflow` skills (the Claude Code element,
  `references/claude-code.md`). `/dev:update-packages` stops without them, so a repo lacking either
  gets that gap reported instead of a schedule.
- **Submodules stay out.** A product repo's run updates only its own workspaces. nzyme has no
  schedule of its own: its dependencies move only in the run of healed (the `sigma` repo), so a
  bump is proven against the consumer that exercises nzyme most before any other repo sees it.
- **`.claude/schedules/update-packages.md`** — `assets/update-packages-prompt.md.tmpl`. What the
  repo adds around the skill: how the task is opened, that the run has no time budget, that it
  lands its own PR, and the
  first sentence of the final message, which becomes the phone notification. It is committed so a
  change to it is reviewed like code and reaches the next run without touching the schedule. A repo
  adds its own steps under "Before Phase 1", for example a check that the credentials its task
  tooling needs have not expired, since a human must renew them.
- **The Paseo schedule.** It lives in this machine's Paseo daemon, not in the repo. A fresh clone, or
  another machine, has none until this element runs there.

  |Field|Value|Why|
  |-|-|-|
  |name|`Weekly package update ({{name}})`|found by `cwd` and prompt, the name is for people|
  |prompt|the block below|the skill is the work; the file is the repo's part|
  |cwd|the repo root of the main checkout||
  |cron, timezone|one weekly slot, Mon–Fri between 08:00 and 20:00, `Europe/Warsaw`|the machine sleeps outside those hours|
  |isolation|`worktree`|a run takes days and must not hold the main checkout|
  |archiveOnFinish|`false`|the worktree keeps the branch while the PR waits for review|
  |provider|`claude/opus`|Paseo stores the `opus` alias and Claude Code resolves it to the newest Opus at each run, so the schedule never pins an old model|
  |mode|`bypassPermissions`|nobody is there to answer a permission prompt|

  The prompt, verbatim:

  ```text
  /dev:update-packages

  If that command did not load the `update-packages` skill, read
  `~/.claude/plugins/marketplaces/kedrzu-skills/plugins/dev/skills/update-packages/SKILL.md` and follow
  it, with `${CLAUDE_PLUGIN_ROOT}` standing for `~/.claude/plugins/marketplaces/kedrzu-skills/plugins/dev`.
  Once the skill's pre-run checks pass, and before its Phase 1, follow `.claude/schedules/update-packages.md`.
  ```

  The fallback is there because `setup.sh` installs the `dev` plugin per checkout path. Paseo starts
  the agent while setup is still running, so in a fresh worktree the command can arrive before the
  plugin does, and then it is plain text.

  Each repo gets its own slot: list the schedules (`paseo schedule ls`, or the Paseo MCP
  `list_schedules`) and take a weekday and hour no other `/dev:update-packages` schedule uses. Two
  runs at once on one machine compete for CPU in their builds and tests.

  The Paseo MCP `create_schedule` sets `isolation` but takes no mode. The schedule inherits the
  calling session's mode and thinking level. `paseo schedule create` takes `--mode` but no isolation.
  So create it through MCP, inspect it, and set a different mode with `paseo schedule update <id> --mode bypassPermissions`.

  Create the schedule only once `.claude/schedules/update-packages.md` is on the branch Paseo cuts
  worktrees from. Before that, a run finds no file.
- **`ARCHITECTURE.md`** records the cadence (weekday and hour) and that the schedule is created per
  machine. It is the only record of the schedule in the repo.

## Placeholders

- `{{name}}` in the schedule name: the product name from the root `package.json`.
- The asset has none. A repo-only step goes in as one more numbered item under "Before Phase 1".

## Compare

- `.claude/schedules/update-packages.md`: by heading section. The repo's own steps stay.
- The schedule is found by `cwd` equal to the repo root and a prompt that starts with
  `/dev:update-packages`. A missing schedule, or one that differs from the table in prompt, slot
  window, isolation, archiving, provider or mode, is a difference. Its diff is the field list,
  current against proposed, shown like a file's. An earlier schedule of the repo with a longer prompt
  of its own is one difference: replace the prompt with the reference one, and move whatever it held
  that the skill does not (access checks, tracker steps) into the repo file.
- Another `/dev:update-packages` schedule in the same slot: a difference; propose a free slot.
