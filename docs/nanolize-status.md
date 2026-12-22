# nanolize status

Tracks [NVlabs/nanolize](https://github.com/NVlabs/nanolize) runs over this repo: one row per package. nanolize rewrites a package into a smaller one and checks the result against tests frozen from the original. Its run state and HTML report live **outside** the repo (`../nanolize-runs/<package>/`); this file is the in-repo record.

**Passing checks are not proof of equivalence.** A delivered rewrite is a candidate for review, never a drop-in merge. The locked Day-1 contract rules still apply (see [CLAUDE.md](../CLAUDE.md), "Pattern schema is a contract").

## Runs

| Package | Run date | Source size (original → rewrite) | Checks | Branch / PR | State |
|---------|----------|----------------------------------|--------|-------------|-------|
| `@keymanapp/keyboard-lint` | 2026-12-19 | -31% bytes (~75% of the shrink was condensed comment mass; code-only ≈-12%) | 613/613 frozen tests | #3135 (merged) | Merged as experiment |
| `@keyboard-studio/contracts` | 2026-12-21 | 68.5k → 20.6k tokens (30%); 7,160 → 2,647 lines | 7/7 vitest checks + 2/2 install steps; `type-surface` failed on whitespace only | `claude/nanolize-fbd2718471424eb7b4991f50416fa85d` at `e6d834d3` (pushed) | **Rejected** — run on a stale base; see Notes |
| `@keyboard-studio/engine` (first pass: 5 modules) | 2026-12-21 | 26.6k → 13.2k tokens (50%); 2,726 → 1,264 lines, 22 files | 10/10 comparison checks + 3/3 install steps; engine suite 5,710 and studio suite 13,530 tests pass; `pnpm lint` green; 1 corpus failure, same on the original | `claude/nanolize-7c65674e77194dda9dc50046f2134897` at `7d2981e8` (local, not pushed); comment restore `b5fe059d` on `nano/engine-restore-id-comments` | **Awaiting review** |

States: `Awaiting review` → `In review` → `Merged` / `Rejected` (say why in Notes).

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

### engine, first pass (2026-12-21)

- Base: `aa38a0204` (origin/main at run time, ancestor verified), the lesson of the stale-base contracts run. Scope: `inventory`, `icon`, `stub-mutator`, `touch-upgrades`, `decision-audit` (22 files under `packages/engine/src`). Everything else (3,901 tracked files: codec, shared, compiler, simulator, validator, ir-query, pattern-apply, marks, loader, ldml-export, fixtures, data, generated dirs, other packages) is carried byte-identical. `marks`, `loader`, `ldml-export` are the second pass and were not touched. Runner: Claude Code, unattended, `untested_capabilities: rewrite`.
- The job reports "delivered with gaps". No leaf earned a knockout-proven test: every check had to build the workspace first, so each runs inline program text and the job calls its role unproven. The 10 checks are therefore original-versus-candidate comparisons that would not necessarily notice a wrong rewrite. 4 of 6 capabilities verified, 2 partial (`no_case_on_original`). 6 kept files were not read to the end by the join check.
- Checks run by hand on the candidate to close that gap: build; `.d.ts` diff of all 497 files in `packages/engine/dist` (same set; 14 files differ in comments only, no signature changed, which is stricter than a name diff); engine suite; studio suite; `pnpm lint`. Corpus sweep: `src/langtags/kmcParity.corpus.test.ts` fails identically on the original commit, so it is not caused by the rewrite.
- `api-surface` v2 overflows the stack on the whole engine package (also on the original), and the whole-package type printer hit `Invalid string length`, so the `.d.ts` diff above replaced it. The job's own `api-surface` check is scoped to the five modules' `public.ts` and uses `notes/api-surface-engine.js`, which prints types from outside the package by name.
- Comments: the candidate lost 17 of 75 spec/FR/D/R id mentions (22.7%; 38% of id-bearing comment lines), all in `decision-audit`. Commit `b5fe059d` restores 16 of the 17 (1.3% still missing: one `FR-005a` mention in `prSummary.ts`). With comments stripped, the seven files are identical to the candidate.
- Run lessons: a Node test environment must exist before the first submit, or the baseline fails in 40 s with no module errors. The carry list must come from `git ls-files` (not the source inventory) or the candidate lacks tracked data such as `exemplars.generated.json`. Carry cannot name test files, ignored files or symlinks. The run cost five jobs; only the last reached delivery.
- Before merging: review `decision-audit` (1,415 → about 700 lines, the largest rewrite) against its consumers in `output`, and run the corpus sweep on a clean `main` to confirm the `kmcParity` failure there.

## Adding a run

1. Add a row to **Runs** when the job delivers; fill the size and check counts from the job's result.
2. Add a dated **Notes** subsection: scope, kept files, any failing check and why.
3. Update **State** as the branch moves through review.
