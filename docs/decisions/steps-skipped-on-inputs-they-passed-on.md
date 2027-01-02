# Steps skipped on the inputs they passed on

## Status

Accepted

## Context

`nzyme git affected` selects test files, by imports or by recorded variants. A consumer whose
verification is mostly not TypeScript gets nothing from it: a Rust workspace, a WebAssembly build,
scripts that play a game. Its steps are whole commands, and they run again in full after a flaky
failure of another step, after a merge that touched only documents, and in the next worktree on the
same code.

> **Measured 2027-01-02 on a consuming project** (a game: Rust rules, a Bevy scene, a Nuxt app): a full
> verification took 6.5 minutes, of which the TypeScript tests were 6 seconds. Of its last 59 merged
> changes with code, 32 touched no game rules and 36 nothing of its Mac app, whose script tests take a
> minute.

## Options Considered

- **Option A — select by the diff against the base.** Trade-off: no store, but a step failing once
  for another reason reruns everything, and so does every further call on the same branch.
- **Option B — teach the import graph Rust.** Trade-off: file-level selection, but `mod`, macros and
  features need a real parser, and Cargo links every test of a crate into one program anyway.
- **Option C — a build system with a content cache (Nx, Bazel).** Trade-off: also restores outputs,
  but each step must become a target with declared inputs, and an input left out is a silent wrong hit.
- **Option D — remember the inputs a command passed on, as variants do for a test.** Trade-off: only
  as fine as the steps are.

## Decision

Option D: `nzyme git affected-step <step> -- <cmd…>`, configured in `nzyme.affected.steps`.

- **Inputs are everything, minus what is taken out.** Every file git does not ignore counts, those of
  submodules included, until an `ignore` glob says it cannot matter. So a new directory or a forgotten
  fixture reruns the step; a list of what to include would skip it. The command line, its directory,
  the step's configuration and the platform count too.
- **The Cargo graph takes crates out.** `cargoPackages` names what the step builds or runs; the
  directories of workspace packages none of them depends on (dev and build dependencies included) do
  not count. Their `Cargo.toml` files still do: features are unified across the workspace, so a manifest can
  change how a shared library is built.
- **Hashes come from git's index.** An unchanged file's blob hash is read, not computed; only changed
  and untracked files are read from the disk.
- **Probes** are commands whose output counts, for inputs outside the repository: a compiler's version.
- **Passes are shared by the worktrees of a clone,** as variants are: a fingerprint holds contents and
  no path of the worktree. Outputs are not: a step with `outputs` is skipped only where its own last pass on
  these inputs left those files untouched. Copying outputs between worktrees was not taken: the
  builds that need it have caches of their own.
- **Only a pass is recorded,** and not when an input changed during the run. A failure removes the
  record of the same inputs.
- **Self-check.** `--force` runs a step whatever is recorded. When it fails on inputs with a recorded
  pass, the command says so: an input is taken out wrongly, or the step is flaky. A consumer that
  merges on skipped steps should run everything this way now and then.

## Consequences

- A rerun after one failed step runs that step and those after it that never passed.
- What the repository cannot show (network, clock, an environment variable, the load of the machine) is
  no input unless a probe prints it.
- A step is the unit: a long one that covers unrelated code is worth splitting.
