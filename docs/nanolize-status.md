# nanolize status

Tracks [NVlabs/nanolize](https://github.com/NVlabs/nanolize) runs over this repo: one row per package. nanolize rewrites a package into a smaller one and checks the result against tests frozen from the original. Its run state and HTML report live **outside** the repo (`../nanolize-runs/<package>/`); this file is the in-repo record.

**Passing checks are not proof of equivalence.** A delivered rewrite is a candidate for review, never a drop-in merge. The locked Day-1 contract rules still apply (see [CLAUDE.md](../CLAUDE.md), "Pattern schema is a contract").

## Runs

| Package | Run date | Source size (original → rewrite) | Checks | Branch / PR | State |
|---------|----------|----------------------------------|--------|-------------|-------|
| `@keymanapp/keyboard-lint` | 2026-12-19 | -31% bytes (~75% of the shrink was condensed comment mass; code-only ≈-12%) | 613/613 frozen tests | #3135 (merged) | Merged as experiment |
| `@keyboard-studio/contracts` | 2026-12-21 | 68.5k → 20.6k tokens (30%); 7,160 → 2,647 lines | 7/7 vitest checks + 2/2 install steps; `type-surface` failed on whitespace only | `claude/nanolize-fbd2718471424eb7b4991f50416fa85d` at `e6d834d3` (pushed) | **Rejected** — run on a stale base; see Notes |
| `@keyboard-studio/glottolog` | 2026-12-21 | 6,455 → 2,925 tokens (45%); 6 files, +184 / −507 lines | 5/5 vitest checks (32 cases) + API output comparison + 3/3 install steps | `claude/nanolize-15d61ed2940d4c219257c152d1d457d3` (local, not pushed) | **Rejected** — stale base; see Notes |
| `@keyboard-studio/glottolog` (re-run) | 2026-12-21 | 6,633 → 3,260 tokens (49%); 6 files, +189 / −488 lines | 4/4 vitest checks + API output comparison + 3/3 install steps; studio `tsc` clean | [#3139](https://github.com/keyboard-studio/keyboard-studio/pull/3139) (merged) | Merged as experiment |
| `@keyboard-studio/contracts` (re-run) | 2026-12-21 | src (excl. tests/generated) 23,721 → 17,743 lines (−25%); code 13,069 → 11,109 (−15%) after rationale restored | 21/22 frozen checks (vitest 1,211 cases, 81 drift guards, downstream `tsc` of 5 packages, install); `api-surface` failed on type-print order only (v2 check: 0 diffs) | [#3141](https://github.com/keyboard-studio/keyboard-studio/pull/3141) (merged) | Merged as experiment |
| `@keyboard-studio/engine` (first pass: inventory, icon, stub-mutator, touch-upgrades, decision-audit) | 2026-12-21 | 22 files, +621 / −2,083 lines (vs base `aa38a0204`) | 10/10 baseline checks passed; on the branch engine build, 351 engine test files (5,710 tests), 921 studio test files (13,530 tests) and `pnpm lint` all pass; gaps `original_coverage_incomplete`, `behavior_obligations_incomplete` | `claude/nanolize-7c65674e77194dda9dc50046f2134897` (local, not pushed) | **Held** — comment-protection gate fails; see Notes |
| `utilities/facet-index` | 2026-12-21 | 50 files, +1,230 / −4,329 lines; 52.1% of 63.5k tokens kept (target 50%, unmet) | 0 failed checks on the candidate; delivered with 4 gaps (see Notes); 2/2 install steps | [#3153](https://github.com/keyboard-studio/keyboard-studio/pull/3153) (draft) | In review |

States: `Awaiting review` → `In review` → `Merged` / `Rejected` (say why in Notes). `Held` = delivered but not pushed (say why in Notes).

## Notes

### contracts (2026-12-21)

- Scope: all 9 capabilities (core types, zod schemas, data loaders, service interfaces, mocks, IR utilities, ir-path, char-utils). Runner: Claude Code, unattended. 4 versions written in about 75 minutes.
- 7 files kept byte-identical (24k tokens), including `src/assignmentMap.ts` (contains literal NUL bytes the token counter rejects) and the `data/` JSON/YAML.
- `type-surface` compares emitted `.d.ts` output exactly. The only difference is line wrapping inside the non-exported `PathsInto` type in `ir-path`; with whitespace ignored the declaration surface is identical. nanolize reports this as "delivered with failures" because its check shows no diff lines to the job.
- No exported names, files or module paths are missing. Not carried over: `README.md`, `CHANGELOG.md`, `data/criteria-summary.md`.
- Before merging: review the rewritten `schemas.ts` drift guards and the mocks against their consumers in `engine` and `studio`, and run `pnpm -r build && pnpm test` on the branch.

#### Verdict (2026-12-21): Rejected — stale base

Merge-gate review after the branch was pushed (`e6d834d3`) found the run
executed on a stale checkout, so the numbers above describe July's package,
not December's:

- Branch base is `56487fca` (2026-07-21), 1,709 commits behind main at
  review time (`79c84d71`). `packages/contracts` grew 95 → 175 files in
  that span; 91 files on main are absent on the branch (decisionRecord,
  confirmedAlphabet, carveDisposition, the capability table, …). Merging
  or rebasing would revert five months of contract evolution. **Do not
  merge this branch; do not open a PR from it against main.**
- Against its own July base the rewrite is structurally clean: exported
  names identical in `pattern.ts` / `keyboard-ir.ts` / `schemas.ts`, barrel
  export count preserved, and all 14 then-existing drift-guard assertions
  preserved (consolidated into one `_DriftGuards` tuple; main now has 81).
  The "no exported names missing" note above holds only against that base.
- Comment lines fell 4,117 → 420 (−90%) against the July base, and
  `README.md` / `CHANGELOG.md` / `data/criteria-summary.md` were deleted,
  not carried over — the rationale those carry (rulings, spec references,
  revision policy) is not explained by the code and would need restoring
  in any future run.
- Path forward if the experiment is still wanted: re-run on current main
  with the docs and ruling/spec comments as protected context, and gate
  the result on downstream `pnpm -r build` + engine/studio tests, drift
  guards, mocks-vs-consumers, and a comment-deletion audit. This branch
  remains only as a July-era bloat map.

### glottolog (2026-12-21)

- Run from the repository root, not `packages/glottolog`: npm cannot install the package alone (`"@keyboard-studio/contracts": "workspace:*"` is a pnpm workspace link, so npm fails with `EUNSUPPORTEDPROTOCOL`). The root pnpm workspace installed cleanly. Only the glottolog capabilities (catalog, relatedness, bridge) were rewritten; the rest of the monorepo (1,383 files) and the generated `src/generated/index.ts` were carried byte-identical. Engine and studio depend on contracts the same way, so their runs need the same root-level setup.
- Runner: Claude Code (`claude-fable-5-2`), unattended submit. Freeze 80 s (no tests needed designing); one candidate; delivered about 10 minutes after Submit.
- Designed tests need `check_validation.test_template` with `--root packages/glottolog`: the root `vitest.config.ts` has an empty `include`, so the job's derived vitest command collects nothing.
- Not verified by the run: type-only exports (`BridgeTarget`, `BridgeOptions`, `ResolvedLanguage`, …). vitest strips types, and the install step compiled glottolog alone, not `studio`, which imports it.

#### Verdict (2026-12-21): Rejected — stale base

- Same failure as contracts: the run started from the local `main` checkout at `56487fca` (2026-07-21), an ancestor of `origin/main` but 1,711 commits behind it (`02a94cc8` at review time). Between that base and main, glottolog gained `src/dialects.ts`, `src/generated/dialects.ts` (14,475 lines) and a `package.json` export, and `bridge.ts` / `types.ts` / `index.ts` changed. Merging the branch would revert those. **Do not merge it.**
- Before the next run: reset the local checkout to `origin/main` and confirm HEAD **equals** current `origin/main` (after `git fetch origin`, `git rev-parse HEAD` = `git rev-parse origin/main`) before calling `open_input_branch`. An ancestor check is not enough — it passes for any stale-but-on-history base, including this one.

#### Re-run (2026-12-21): delivered as PR #3139, merged

- Job `40af66e3` on `02a94cc8` (current `origin/main`). One author attempt, no repairs, about 21 minutes.
- Added a `glottolog-dialects` capability and carried both generated files. Dropped the codegen-determinism check: the CSVs are no longer tracked, so it would only skip.
- `dialects.ts` was carried unchanged: the job found no valid test for it. The job's 2 designed tests for the generated data were left out of the PR.
- Closes the earlier gap on type-only exports: `studio`'s `tsc --noEmit` is clean against the rewrite.
- Local checks needed Node 22.19 and a fresh `pnpm install`; the reset left `node_modules` without workspace links.
- Merged 2026-12-21 as `457d3795` after muse-triage approve-park (differential harness: 103,508 base-vs-head checks equivalent) and a rationale-restoration commit (`19ad36db`: pseudo-family labels + pin-bump procedure, tier definitions, no-default-cap rule; `Languoid` kept explicit fields so the `.d.ts` shape is unchanged). Comment lines in the six rewritten files: 217 → 50.

### contracts re-run (2026-12-21)

- Job `5ec9e28c` on `02a94cc8` (equal to `origin/main` at start), run from the repo root with Claude Code (`claude-fable-5-2`), scope all (14 contracts capabilities). Carried byte-identical: the rest of the monorepo, contracts `README.md` / `CHANGELOG.md` / `data/**`, `assignmentMap.ts` (NUL bytes), `surveySession.ts`, `unicodeData.generated.ts`. 7 designed tests for 3 leaves.
- Delivered candidate-6 after 1 repair round. 21 of 22 checks passed. The failure, `api-surface`, compared TypeScript's printed type text, so union-member and property *order* changed the output with no type change. A v2 check (sorted unions/props, private aliases expanded) shows 0 differences; use it for future TS runs. Two later repair rounds hit the Claude 5-hour limit and the job was cancelled; no shrink pass ran.
- Comment loss: the rewrite cut comment lines 10,652 → 3,738 and deleted `src/unicode/README.md` (not in carry). Restored in two commits on the PR branch: the README, and rationale comments (why, invariants, spec/ruling citations, worked examples, warnings) across 87 files. An AST guard (TS printer, `removeComments`) proves those 87 files' code is identical to candidate-6. After restoration: 6,634 comment lines, 822 citation lines (849 on main).
- Gates on the branch: contracts 61 files / 1,392 tests, `pnpm build && pnpm test` across the workspace, `tsc -b --force` over contracts/engine/keyboard-lint/glottolog/studio, `pnpm lint` (0 errors).
- Environment: the repo had become a shallow clone during the run (`.git/shallow` at `02a94cc8`), which made the result branch look unrelated to `main`; fixed with `git fetch --unshallow`. Prebuild and the pre-push hook need Node ≥ 22.19.

### engine, first pass (2026-12-21)

- Job `7c65674e` on `aa38a0204` (equal to `origin/main` at start), run from the repo root with Claude Code, scope per `nanolize-runs/engine/BRIEF.md`. About 20 minutes of job time; delivered `completed_with_gaps`.
- Baseline `api-surface` (v2) printed 2,555 characters and was not truncated.
- Branch checks (Node 22.24): engine `tsc -b`, engine tests, studio tests and `pnpm lint` pass.
- Comment audit against the run base `aa38a0204` (22 changed non-generated `.ts` files): comment lines 935 → 101 (−89%); lines citing spec / FR / ruling / D-id / criteria 58 → 39 (−33%). **This fails the 25% gate**, so the branch is not pushed. Same failure as the first contracts run; restore rationale comments before any PR.
- Trap: the run checkout's local `main` is stale (`02a94cc8`); diff against `aa38a0204` or `origin/main`, never local `main`.

### facet-index (2026-12-21)

- Job `be290645` on `2cf9f5606` (equal to `origin/main` at start; checked after clone). Scope: the classifiers and index-build capabilities; 3,874 other files carried byte-identical. About 30 minutes of job time.
- Delivered with gaps `original_retained_checks_not_passed` and `current_full_behavior_comparison_missing_or_failed`. Cause: the run's `api-surface` check printed 458,702 bytes for the original, hit the check's output cap and was killed (exit −9), so nothing could be compared. The candidate failed 0 checks. The v2 template had only been validated offline; it needs a hash mode for packages with many exports (`nanolize-runs/facet-index/notes/api-surface-facet-hash.js`: one 16-character sha256 prefix per export, 8,119 bytes; `FULL=1` prints the text).
- Run by hand in one environment: original and candidate give 0 differences across 222 exports (hash and full). This is not the job's own comparison; the job still records the gap until the baseline is re-captured with the hash check.
- `original_coverage_incomplete` / `behavior_obligations_incomplete`: the `monorepo-rest` carry has no valid test, as expected. The keyboards corpus was absent from the job tree, so one real-corpus case skips and the CLI check uses fixtures only.
- Comment audit (crude count of `//`, `*` and `/*` lines in 100 non-fixture source files): comment lines 2,910 → 1,109 (−62%); lines that cite spec / FR / ruling / D-id / criteria 235 → 234. The 25% gate passes, but 62% of all comment lines went; review the rationale loss before merging.
- Branch checks (Node 22.24, run checkout detached at the candidate): facet-index vitest 45 files / 288 tests pass; `pnpm lint` 0 errors (65 warnings). `pnpm lint` needs `contracts`, `engine`, `glottolog` and `keyboard-lint` built first, or studio-importing steps fail with `ERR_MODULE_NOT_FOUND`. The pre-push hook also fails on the system Node 18: `nvm use 22.24.0` before pushing.
- Pushed as draft [#3153](https://github.com/keyboard-studio/keyboard-studio/pull/3153) on 2026-12-21. CI `build` and `fast` pass; `muse-triage/review` had not posted at last check. Open before ready: confirm the restored comments read correctly.
- Rationale restored (2026-12-22, commit `eb377c3e` on #3153): comment lines in the 50 changed files 2,013 → 1,819 (original → restored; the rewrite had cut them to about 1,100); id-bearing lines 152 → 154. AST guard (`code-unchanged.js`, comments stripped) shows code identical to the rewrite in all 50 files; 288 tests and `pnpm lint` pass. Restored by six parallel per-file-group agents, not hand-checked line by line.
- Index rebuild (2026-12-22): building the full index (927 keyboards, 30 facets, 100% coverage) with the original (`2cf9f5606`) and the candidate over the same corpus pin gives byte-identical output (sha256 `4853bd62…`). Both differ from the committed `docs/keyboard-facet-index.json`, so the corpus pin has moved since it was last built; that drift is not the rewrite's. Run as `npx tsx --tsconfig utilities/facet-index/tsconfig.json utilities/facet-index/cli.ts --out <path>` from the repo root.

## Adding a run

1. Add a row to **Runs** when the job delivers; fill the size and check counts from the job's result.
2. Add a dated **Notes** subsection: scope, kept files, any failing check and why.
3. Update **State** as the branch moves through review.
