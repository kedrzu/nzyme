# @nzyme/affected

Selects the tests a change can affect: by the import graph since a base, and by **variants** — what a
test depended on when it last passed, with the hashes of that code. Bun only. The command is
`nzyme git affected` (`@nzyme/cli`); this package is its core. Why it is built this way:
`docs/decisions/file-level-affected-selection-by-full-import-scan.md` and
`docs/decisions/variant-based-test-selection.md`.

## Configuration

`nzyme.affected` in the root `package.json` (`base/AffectedConfig.ts`): `baseBranches`, `aliases`,
`rewrites`, `fullRunTriggers`, `ignore`, and `suites`:

```json
"suites": {
    "unit": { "patterns": ["packages/**/*.test.ts"], "fullRunTriggers": ["packages/db/src/schema/**"] },
    "e2e": { "traced": true }
}
```

A suite's `patterns` are optional: they are only the default of a `--suite` run given no patterns.

A suite's `fullRunTriggers` add to the global ones. A trigger with no glob character names one file,
which counts while it exists even when git ignores it (an install stamp). A test with no matching
variant runs: in a `traced` suite always; in a static suite when the suite's triggers changed (a
dependency update never lets a test skip), otherwise only when the base diff selects it.

A test of a static suite runs from its own package's sources and from the builds of the packages it
imports, so a record is refused (`stale-build`) when one of those builds was not made from the current
sources, by the TypeScript build info of the package.

No import shows a file a test reads through `fs` or a module it loads through a computed `import()`.
A computed `import()` ties the variant to every file under its file's directory. For `fs` reads, a
static suite's run can be traced: `nzyme git affected --junit` sets `NZYME_FS_TRACE_DIR`, and with
`@nzyme/trace/fs-preload` first among the runner's preloads each test file's reads are recorded
(`fsTrace/readFsTrace.ts`), each credited to the module that made it, a built file mapped to its source
through its `.js.map`. The variant then holds the walked files the test read — its own reads, what every
module it loads read anywhere in the run, and its `__snapshots__` file — in full and wherever
they are (an `ignore` glob does not hide them), and the list of each directory it read the entries
of. An untraced run, or a test that started a process, a worker, the Bun shell, `Bun.build` or a recursive `cp` (whose reads the trace
cannot see), falls back to every file nothing imports of each package owning one of its files (minus
`ignore`), where a read reaching into another package is not seen and must be a `fullRunTriggers`
entry. A file added to or removed from any listed set is a change too.

## Steps

Whole commands (a Rust test run, a build) are skipped while nothing they depend on has changed since they
passed, in any worktree of the clone: `nzyme git affected-step [--force] <step> -- <cmd…>`, decision
`docs/decisions/steps-skipped-on-inputs-they-passed-on.md`. Every file git does not ignore is an input
until the step's configuration takes it out:

```json
"steps": {
    "rules": {
        "cargoPackages": ["rules", "bots"],
        "ignore": ["docs/**", "**/*.md", "packages/**"],
        "probes": ["rustc -vV"]
    },
    "levels": { "ignore": ["docs/**"], "outputs": ["packages/app/public/levels/**"] }
}
```

- `ignore` — root-relative globs of files that cannot change the outcome.
- `cargoPackages` — takes out the directories of workspace packages none of these depends on.
- `probes` — shell commands whose output counts too.
- `outputs` — files the step makes for later steps: it is skipped only where its last pass left them.

`--force` runs the step anyway, and reports a failure on inputs it had passed on.

## Modules

- `fingerprint/fingerprintFile.ts` — a file's `body` hash (outermost function bodies) and `top` hash
  (the rest), types and comments stripped in scripts; `.vue` split by block (global styles and the
  `<script setup>` imports are top); SFC blocks and stylesheets hashed with whitespace normalised.
  It also lists the literal `import('…')`s of the load-time code (`loadImports`), which load with the
  module.
- `selector/openTestSelector.ts` — `select`, `record`, `invalidate` and `audit` for one suite.
- `selector/buildVariant.ts` — what a variant holds: entry files and their imports in full, executed
  files in full, their static imports `top` only — in full when a server ran them anywhere in the run
  (`TestRun.runExecuted`) — assets by bytes, and the `package.json` of every workspace package owning
  one of its files, by the part that decides how the package loads (`fingerprintPackageJson()`: no
  `version`, `scripts`, `devDependencies` or publishing metadata) unless the test reads it too; plus the file listings (`selector/FileListing.ts`) above. In the variant
  graph a rewrite target imports its source (`x.loc.ts` → `x.loc.yaml`).
- `selector/findStaleBuildFile.ts` — the build-freshness check of a static suite's record.
- `build/createBuildInfoReader.ts` — the source versions TypeScript build infos record, shared with
  `@nzyme/trace`'s build check.
- `step/openStep.ts` — the state of a step, whether it can be skipped, and its record
  (`step/StepStore.ts`, beside the variants in `steps-v<N>/`).
- `store/VariantStore.ts` — the variants, in `<git-common-dir>/nzyme-affected/`, shared by every
  worktree of a clone; at most 20 per test.
- `junit/readJunitResults.ts` — per-file results of a bun test or Vitest JUnit report.
- `playwright/` — the Playwright test list and `TracedTestResult`, the line `@nzyme/trace`'s reporter
  writes for `nzyme git affected-record`.
- `base/` — selection by the import graph since a base.
