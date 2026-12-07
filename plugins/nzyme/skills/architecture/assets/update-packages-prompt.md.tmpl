# Weekly package update

The scheduled `/dev:update-packages` run follows this file once the skill's pre-run checks pass and
before its Phase 1. The update itself is the skill's; this file holds what the repository adds
around it.

## Scope

Update only this repository's own workspaces. A git submodule (`nzyme`) is a library other
repositories consume too, and its dependencies move in one place only, the run of the repository
that owns its updates, so a bump that suits this repository cannot break another consumer. Leave
every manifest and lockfile inside a submodule as it is and open no submodule PR; a dependency the
submodule holds back is a skip in the report, not a reason to edit it.

The tools whose versions come from nzyme's root `package.json` (Bun with `@types/bun`, tsgo,
oxlint, oxfmt, eslint, nx) stay at the versions the pinned nzyme declares. nzyme's own lint and
build run on this repository's copies, so they move when the nzyme pin moves, never ahead of it.

## Before Phase 1

1. Open the task through `git-workflow` **start**, titled `Update packages YYYY-MM-DD` (today's ISO
   date). Its description says this is the scheduled weekly run and lists `bun outdated -r`
   deduplicated to package/version pairs, grouped into majors and minor/patch: the raw output repeats
   every package once per workspace.

## While working

Nobody watches the run and it has no time budget. The machine sleeps outside Mon–Fri 08:00–20:00,
so a run may span several days; never narrow the scope to finish sooner.

## When the skill is done

The owner wants this run to land itself. `git-workflow` lands only on the owner's request, and this
file is that request, standing for every scheduled run. Once **publish** has the PR ready, merge it
through `git-workflow` **land**: when its CI is green, or right away in a repository without CI, where every batch already passed the full
`verify`. A red CI the run cannot fix leaves the PR open, and the final message says why.

## The final message

Start it with one self-contained sentence of at most 220 characters: Paseo sends it to the owner's
phone as the push notification. Below it, what was updated, what was skipped, whether it landed, and links
to the PR and the task.
