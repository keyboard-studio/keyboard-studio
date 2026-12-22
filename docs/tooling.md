# Tooling reference

Build, test, lint, and E2E detail for the monorepo. [CLAUDE.md](../CLAUDE.md) carries the
short form — the commands you need to know without looking anything up. This file carries the
*why*: what each checker exists to catch, which artifacts are generated versus committed, and
which E2E specs are live.

Find things in here with `pnpm run spec-search "<query>"` rather than reading the whole file.

## Commands

Package manager is **pnpm 9** (Node **≥ 22.19.0**). Run from the repo root unless noted.

| Task | Command |
|------|---------|
| Install | `pnpm install` |
| Build everything | `pnpm build` (runs `prebuild` first) |
| Typecheck | `pnpm typecheck` |
| Test everything | `pnpm test` (`pnpm -r test` → each package's vitest) |
| Lint / format | `pnpm lint` · `pnpm format` (Prettier) |
| Architecture boundaries | `pnpm depcruise` |
| Crew-file consistency | `pnpm crew-lint` |
| Run the studio SPA | `pnpm dev` |
| Search the spec corpus | `pnpm run spec-search "<query>"` |
| Diagnose the Crowdin round-trip | `pnpm run crowdin:diagnose` |
| Sort Tier A catalogs | `pnpm run i18n-catalog-sort` |
| Normalize Tier B Crowdin catalogs | `pnpm run content-i18n-normalize` |

### Why the Node floor is 22.19

`@lingui/cli` uses `node:fs.globSync`, and its CLI entry is gated on `import.meta.main`, which
does not exist before 22.19. On an older Node every `lingui` subcommand exits 0 having printed
nothing and written nothing — `messages:extract` appears to succeed while producing no diff, and
`i18n-catalog-lint` then misreports every committed catalog as an orphan. The floor is in the
root [package.json](../package.json) `engines` and [.nvmrc](../.nvmrc).

### Pre-push lint guard

`pnpm install` runs `prepare`, which copies [.githooks/pre-push](../.githooks/pre-push) into the
clone's git hooks directory ([scripts/install-git-hooks.mjs](../scripts/install-git-hooks.mjs)). A
push that touches anything beyond `*.md`, `*.txt`, `docs/`, `specs/` and `.specify/` runs
`pnpm lint` first (about two minutes) and aborts if it fails. It copies one file instead of
setting `core.hooksPath`, so other tools' hooks keep working, and it never overwrites a
`pre-push` hook it did not write. Bypass once with `git push --no-verify`; CI stays the backstop.
Agents hit the same hook, so they must not bypass it.

### What `pnpm lint` actually runs

ESLint over `packages/*/src`, then in order:

- `pnpm depcruise` — dependency-cruiser fitness functions; cross-package layering / team-split /
  dependency-root rules in [.dependency-cruiser.cjs](../.dependency-cruiser.cjs).
- `pnpm crew-lint` — [utilities/crew-lint/index.js](../utilities/crew-lint/index.js), 7
  machine-enforced checks over `.claude/**/km-*` crew files: no python fences, no emoji, no
  phantom package paths, no line-number self-refs in km-triage.md, km-qc rubric agreement,
  roster consistency, sentinel spelling. The full check list is in
  [.claude/agents/km-README.md](../.claude/agents/km-README.md). Run it after touching any
  `.claude/**/km-*` file — every drift class it catches has shipped before.
- `pnpm run facet-lint` — [utilities/facet-lint/index.js](../utilities/facet-lint/index.js),
  plain-node checker over `content/facets/**` records.
- `pnpm run facet-index-lint` —
  [utilities/facet-index-lint/index.js](../utilities/facet-index-lint/index.js), validates
  `docs/keyboard-facet-index.json` against `content/keyboard-facets/*.yaml` per contract
  X1–X7 / C1–C5.
- `pnpm run adaptation-catalog-lint`
- `pnpm run i18n-catalog-lint` — drift **and** message-id key order of
  `packages/studio/src/locales/*/messages.json` (see Catalog sort order below). Also fails on any
  empty (`""`) target-locale value: a new UI string lands with its French in the same change, or
  the next Crowdin sync turns the blank into English. And fails on a key that appears twice in any
  locale's raw catalog text, which parsing alone hides (the last copy wins, so a blank original
  survives under an appended translation).
- `pnpm run content-i18n-freshness` — tsx-run `utilities/i18n-content-extract/cli.ts --check`;
  freshness of `content/i18n/en/*.json` against a fresh extraction. Single-sources the
  `flowQuestions.json` freshness the plain-JS `content-i18n-lint` can't re-derive from TS-module
  question definitions (spec 073 T015).
- `pnpm run content-i18n-lint` —
  [utilities/content-i18n-lint/index.js](../utilities/content-i18n-lint/index.js), Tier B's
  counterpart to `i18n-catalog-lint`: checks `content/i18n/en/*.json` against a fresh extraction
  from the content records, plus target-locale key-set parity for any locale that has started
  translating a given catalog — including `flowQuestions.json` as a parity-only catalog
  (spec 046 T031, spec 073 T014).
- `pnpm run test-antipattern-lint` —
  [utilities/test-antipattern-lint/index.js](../utilities/test-antipattern-lint/index.js), bans
  `expect(true).toBe(true)`-style tautologies across all `packages/*/**/*.test.ts` and hardcoded
  survey question-order `.map((q) => q.id)).toEqual([…])` snapshots.
- `pnpm run token-lint` — [utilities/token-lint/index.js](../utilities/token-lint/index.js), bans
  hard-coded hex/rgb/hsl color literals in `packages/studio/src/**/*.ts(x)` against a baseline
  ratchet (see utilities/token-lint/README.md).
- `pnpm run spec-number-lint` —
  [utilities/spec-number-lint/index.js](../utilities/spec-number-lint/index.js), fails on two
  `specs/NNN-*` folders claiming the same number (#1505's root-cause fix — a feature number is
  claimed on a branch and nothing checked it was still free at merge time).
- `pnpm run check:privacy-record` —
  [utilities/privacy-record-check/index.js](../utilities/privacy-record-check/index.js), fails
  when a server-side personal-data surface in the tree is not named in
  `docs/privacy/processing-record.md` (spec 096).
- `pnpm run standards-lint` —
  [utilities/standards-lint/index.js](../utilities/standards-lint/index.js), keeps
  [CODING_STANDARDS.md](../CODING_STANDARDS.md) and the checks it cites in step: every
  `depcruise:`/`eslint:`/`pnpm:`/`check:` reference must resolve, and every dependency-cruiser
  rule and every `pnpm lint` step must be cited. A new check lands with its line in the
  standards file.

### Catalog sort order

`pnpm run i18n-catalog-sort`
([utilities/i18n-catalog-sort/index.js](../utilities/i18n-catalog-sort/index.js)) rewrites
`packages/studio/src/locales/<locale>/messages.json` in message-id order; `--check` reports
instead.

**Why order is enforced:** Lingui's default `orderBy` is `"message"`, so a new string lands
wherever its English text sorts — beside an unrelated area — and two branches that each add one
string collide on the same hunk, making every merge a hand-resolved "keep both sides".
[lingui.config.ts](../packages/studio/lingui.config.ts) now sets `orderBy: "messageId"` so
`messages:extract` emits that order, and this utility enforces it on the committed files because
extract is not the only writer (Crowdin downloads and hand edits are too). Its comparator
deliberately mirrors Lingui's own `orderByMessageId` (plain `localeCompare`) — a codepoint sort
disagrees on camelCase segments and the two would overwrite each other forever.

Not part of `pnpm lint` — it's the fix; the check half runs inside `i18n-catalog-lint`, which
imports `checkCatalogDir` from here so there is one definition of "sorted". Also called by
[crowdin-download-translations.yml](../.github/workflows/crowdin-download-translations.yml)
after the download.

### Crowdin round-trip helpers

`pnpm run crowdin:diagnose`
([utilities/crowdin-diagnose/index.js](../utilities/crowdin-diagnose/index.js)) is read-only;
needs `CROWDIN_PROJECT_ID` + `CROWDIN_PERSONAL_TOKEN`, network, and is **not** part of
`pnpm lint`. It answers "why does the download return English/empty?" by reporting per-locale
progress, root-vs-branch string placement, the file inventory, and the export settings, then
names one verdict with a fix. `pnpm run crowdin:diagnose:selftest` needs no credentials and
drives the script against a mock API.

`pnpm run content-i18n-normalize`
([utilities/content-i18n-normalize/index.js](../utilities/content-i18n-normalize/index.js))
mutates `content/i18n/<locale>/*.json`: any target value byte-identical to its `en/` source
becomes `""`, since Tier B (unlike Tier A's Lingui-compiled `messages.json`) falls back to
English at render time only on an empty value. Not part of `pnpm lint` — it's a fix, not a
check. Called by
[crowdin-download-translations.yml](../.github/workflows/crowdin-download-translations.yml)
between the Crowdin download and the commit/push step; see that workflow's header for why they
can't be one `crowdin/github-action` step.

## prebuild

**`prebuild` is not optional for a clean checkout.** `pnpm build` runs it automatically, but a
bare `tsc -b` inside a package will fail without it. It does codegen/fetch steps, all producing
build artifacts you should regenerate rather than hand-edit:

- `fetch-langtags` — downloads the pinned SIL `langtags.json` (MIT; SHA-256 pinned in
  [scripts/langtags-version.json](../scripts/langtags-version.json); raw file gitignored under
  `packages/engine/data/langtags/`). CI runs this one (cached on the pin file) so the langtags
  codegen-determinism re-derive check has its input; without the file that test is a visible
  skip, not a silent pass.
- `codegen-langtags` — derives the slim lookup index into
  `packages/engine/src/langtags/generated/` from the downloaded data.
- `compile-recognizer-rules` — codegens `content/recognizer-rules/*.yaml` →
  `packages/engine/src/recognizer/rules/generated/*.ts`.
- `codegen-charnames` — derives a codepoint → Unicode NAME lookup (0x0020..0x2FFFF,
  algorithmic/range-marker names excluded) from the checked-in `lib/ucd/UnicodeData.txt` into
  `packages/engine/src/character-discovery/generated/charnames.generated.json`. ~1.4 MB,
  gitignored (see the directory-local `.gitignore` there) and regenerated by this prebuild step.
- `fetch-sldr` — downloads the pinned SIL SLDR source tarball (MIT; commit + tarball SHA-256
  pinned in [scripts/sldr-version.json](../scripts/sldr-version.json)) and extracts the locale
  tree to the gitignored `packages/engine/data/sldr/sldr/`; `LICENSE` + `SOURCES.json` beside it
  are committed. Fails loudly on a placeholder pin, a checksum mismatch, a truncated body, or an
  HTML error page served as a tarball.
- `codegen-exemplars` — bakes CLDR (`cldr-misc-full`, version pinned in
  [scripts/cldr-version.json](../scripts/cldr-version.json), integrity pinned by the pnpm
  lockfile) plus the SLDR extract into
  `packages/engine/src/character-discovery/generated/exemplars.generated.json` — the offline
  exemplar index behind [specs/044-cldr-sldr-exemplars/](../specs/044-cldr-sldr-exemplars/).
  ~1.2 MB and **committed** (unlike the two artifacts above — it is under the contract's 2 MB
  budget and its diff is the review surface when a pin is bumped). Regeneration from the same
  pins is byte-identical, and it validates every stored set through the engine's own
  `parseUnicodeSet`, imported from source under Node type stripping (importing the compiled
  module would be circular).
- `codegen-normalization-regressed` — derives the studio's slim list of keyboard ids the corpus
  harness found `regressed` under the spec 086 normalization step from the committed
  [docs/context-normalization-verification.json](context-normalization-verification.json) into
  `packages/studio/src/lib/generated/normalizationRegressed.generated.json`. Tiny and **committed**
  (so studio tests need no prebuild); `normalizationVerification.test.ts` fails when it drifts from
  the record. Needs no corpus checkout.

Not in the prebuild chain: `pnpm run codegen-host-layouts` derives the studio's reference
host-layout tables (spec 076 FR-023) from the Keyman basic keyboards in `../keyboards/release/basic`
(Windows US, US-International, French, German, UK) into
`packages/studio/src/lib/generated/hostLayouts.generated.json`. The output is **committed**,
because Vercel builds have no corpus. `referenceHostLayouts.codegen.test.ts` re-derives it
wherever the corpus is present and fails when it is stale; re-run the script after a corpus
bump that touches one of those keyboards.

Not in the prebuild chain: `pnpm run check-exemplar-staleness` **reports** — never applies —
when either pin has fallen behind upstream, so a stale pin can't silently change the index under
a review. `node scripts/gen-exemplar-baseline.mjs` regenerates the pre-feature regression-floor
fixture; do that only alongside a CLDR pin bump, and review the diff. Also outside this chain:
`node utilities/facet-index/ucd/codegen-ucd.mjs` (the standalone facet-index tool's own UCD
codegen) additionally writes `packages/engine/src/facets/generated/scriptLookup.ts` from the same
parse as its primary output — a cross-workspace-boundary write (a `utilities/*` tool emitting
into a `packages/engine` package) done so the engine's casing facet
(`packages/engine/src/facets/casing.ts`, spec 048 FR-008) can never drift from the offline tool's
own script-identity data.

## Keyman compiler dependencies

The compiler wasm is **not** a prebuild artifact: it ships inside the `@keymanapp/kmc-kmn` npm
dependency (pinned in `packages/engine/package.json`; the pnpm lockfile is the version/integrity
source of truth), loaded at runtime as a sibling of that package's `wasm-host.js`. See
`packages/engine/src/compiler/index.ts` and `packages/studio/vite.config.ts`
(`optimizeDeps.exclude`).

The **package** compiler is a second, separate Keyman dependency: `@keymanapp/kmc-package`,
exact-pinned to the same `19.0.240-alpha` as `kmc-kmn`. It turns a `.kps` descriptor into an
installable `.kmp` and is **pure JS — no wasm** (jszip + marked +
`@keymanapp/{common-types,developer-utils}`, and the `kmp.json` schema validator is a
precompiled ajv standalone), so it needs no `optimizeDeps.exclude` entry and no network. See
`packages/engine/src/output/kmp.ts`. Keep the two versions in step when bumping either: they
share `common-types` / `developer-utils` at an exact pin.

## Running a subset of tests

The test script in each package is `vitest run`.

- One package: `pnpm --filter @keyboard-studio/engine test`
- Watch a package: `pnpm --filter @keyboard-studio/engine test:watch`
- One file: `pnpm --filter @keyboard-studio/engine test src/codec/parse.test.ts`
- One test by name: append `-t "round-trips"`

**Never run bare `vitest` at the repo root** — the root `vitest.config.ts` intentionally has an
empty `include`; tests only resolve through each package's own config.

Suites outside the pnpm workspace need their own invocation, and CI runs each explicitly:

- `/api` functions: `npx vitest run --config api/vitest.config.ts`
- i18n utilities: `pnpm run test:i18n-utilities`
- spec-trace: `pnpm run test:spec-trace`
- facet-index: `pnpm run test:facet-index`
- kbgen: `pnpm run test:kbgen` (typecheck + tests; it imports engine `src/` internals by relative path, so this is the only thing that catches an engine rename)
- corpus-mine: `pnpm run test:corpus-mine` (typecheck + tests; the spec 087 corpus mining harness, relocated out of studio `src/decisions/` — it imports studio/engine `src/` by relative path)
- nfd-tolerance-corpus: `pnpm run test:nfd-tolerance-corpus`
- km-triage-app: `pnpm run test:km-triage` (`node:test`, not vitest; the glob is quoted so Node
  expands it — Node 22 does not accept a bare directory argument to `--test`)
- supportability-scanner: `pnpm run test:supportability-scanner`
- corpus-eval: `pnpm run test:corpus-eval` (typecheck + tests; §7.5.1 corpus evaluation — it imports engine/contracts `src/` by relative path, so this is what catches a rename in the codec/recognizer/strategy-selector it composes)

### Corpus-gated tests

Many engine/studio/facet-index tests `skipIf` the sibling `../keyboards` checkout (the
`keyboard-studio/keyboards` fork, `release/` tree) is absent. CI checks that corpus out —
sparse `release/`, depth 1, **pinned** to the commit in `KEYBOARDS_CORPUS_SHA` at the top of
[ci.yml](../.github/workflows/ci.yml) — and moves it to `<repo>/../keyboards`, so those tests run
on every PR against one known corpus. It also sets `KEYBOARDS_REPO` to that path for the studio
postbuild and dev server. When the fork moves, bump the pin deliberately and re-run the
corpus-gated tests locally against the new commit first.

The `.kmn` reader (spec 116) has its own corpus suites, run through the engine's
`vitest.corpus.config.ts`
(`pnpm --filter @keyboard-studio/engine exec vitest run --config vitest.corpus.config.ts <path>`):

- `src/codec/reader-regression.corpus.test.ts` holds the reader to the IR, node-id, opaque-reason
  and comment counts recorded in `specs/116-ng-parser-adoption/evidence/reader-differential.md`.
- `src/codec/reader-timing.corpus.test.ts` is the read-time budget (opt-in, `KS_CORPUS_PERF=1`):
  locally, total within 2x the recorded baseline (`evidence/baseline.md`), slowest file within
  300 ms. On CI (`CI=true`) the hosted runner is the wrong machine for that baseline, so the
  test instead allows 1.3x the slowest recorded CI runs in the same file's CI section;
  re-record that section by hand from main's CI logs when the reader's speed legitimately
  changes.
- `src/codec/ng/lexer-equivalence.corpus.test.ts` checks the locally patched lexer emits exactly
  the unpatched upstream token stream; `parser-equivalence.corpus.test.ts` checks the local
  FIRST-set prediction patch changes no parse result.
- `src/shared/rule-shape-equivalence.corpus.test.ts` checks the rule-shape accessors against the
  rule splitters they replaced; it fails only on a disagreement research R5a does not explain.

### Vendored Keyman parser

`packages/engine/src/codec/ng/` is a snapshot of Keyman's next-generation `.kmn` parser front end.
To re-sync it: `node scripts/vendor-ng-parser.mjs <keyman-checkout> <commit>`. The script reads
each file with `git show <commit>:<path>`, never the working tree. It does not re-apply local
patches: re-apply those by hand from `codec/ng/PROVENANCE.md`, update the commit recorded there,
then run the reader corpus suites above.

### Headless author

The scripted author ([spec 107](../specs/107-headless-scripted-author/quickstart.md)) walks the
studio's own step logic without a browser, replays the result, and runs the consistency gates. It
reads the sibling `../keyboards` corpus, so it runs under the studio's `vitest.corpus.config.ts`
(from `packages/studio`; the full walkthrough is the
[quickstart](../specs/107-headless-scripted-author/quickstart.md)).

| Tier | Run | Where |
|---|---|---|
| One case | `KS_AUTHOR_CASE=<id> npx vitest run --config vitest.corpus.config.ts src/test/headlessAuthor/authorCase` | on demand |
| PR set | the `headless-author` job in [ci.yml](../.github/workflows/ci.yml) | every PR that touches studio or engine |
| 32 harness cases | `KS_AUTHOR_HARNESS=1 npx vitest run --config vitest.corpus.config.ts --silent=false --reporter=verbose src/test/headlessAuthor/harnessCases` | on demand |
| 32 harness cases + PR set x 8 profile variants | `KS_AUTHOR_SWEEP=cases` (sweep test) | nightly, on demand |
| Latin slice / whole eligible corpus | `KS_AUTHOR_SWEEP=latin` or `eligible` | weekly, on demand |

vitest hides console output from passing tests, so pass `--silent=false --reporter=verbose` to see the per-case
reports of a green run.

Sweep variables (the file skips with a `[WARN]`, never a silent pass, when `KS_AUTHOR_SWEEP` is unset):

- `KS_AUTHOR_SWEEP` — `latin`, `eligible` or `cases`.
- `KS_AUTHOR_SHARD` — `k/n`, run shard `k` of `n` (default `1/1`).
- `KS_AUTHOR_ONLY` — re-run one swept case id alone.
- `KS_AUTHOR_REPORT_DIR` — where `headless-report-<tier>-<k>of<n>.json` is written (default: the cwd).

The scheduled run is [headless-sweep.yml](../.github/workflows/headless-sweep.yml): never on
`pull_request`, never a required check. Its `summarise` job merges the shard reports and
[scripts/file-sweep-issues.mjs](../scripts/file-sweep-issues.mjs) files each new failure as a
`headless-sweep` issue (or comments on the open one); failures owned by a spec 106 known gap are
summarised, not filed. Test the script with `pnpm run test:sweep-issues` (CI runs it too).

**PR-set rule.** Adding the keyboard to `prSet.json` (with a reason naming the bug) is part of fixing
a keyboard-specific bug, in the same PR, so the PR set guards the fix from then on. More than 6
entries needs a re-measured PR budget.

## Journey corpus (spec 032)

Hand-authored, replayable end-to-end user-workflow fixtures — a headless (no DOM, no
Playwright) alternative to the E2E specs below, for exercising the survey routing engine and
its manifest edge coverage.

- Fixtures: `content/journeys/*.yaml` — `bafut-end-to-end.yaml` (Track 1 copy, full spine),
  `bj-cree-woods-track2.yaml` (Track 2 adapt, the real `bj_cree_woods` keyboard), `minimal-defaults.yaml`
  (shortest supported spine pass, defaults only), `backtrack-journey.yaml` (a routing-group
  backtrack, qwerty → azerty).
- Harness: `packages/studio/src/survey/journeyFixture.ts` (schema + parser) and
  `packages/studio/src/survey/journey-runner.ts` (`replayJourney()` — drives
  `steps/advance.ts`/`steps/reducer.ts` for cross-manifest-step transitions and
  `survey/SurveyRunner.tsx`'s exported `evalCondition`/`resolveNext`/`advanceThrough` for
  intra-step question routing). Run via `pnpm --filter @keyboard-studio/studio test`
  (`src/survey/journey-runner.test.ts`).
- Coverage gate: `packages/studio/src/test/journeyCoverage.ts`'s `computeCoverageReport()`
  compares the fixtures' declared step ids against `buildManifestStepGraph()`'s full manifest
  step/edge set — report-only (always exits 0; a ratchet/hard-fail mode is a deferred
  follow-up). Generate `docs/journey-coverage.json`:

  ```
  pnpm --filter @keyboard-studio/studio run coverage:report
  ```

  Only this command writes the file: it runs `vitest run --mode coverage-report`, and the same
  spec under a plain `pnpm test` computes the report without rewriting `docs/journey-coverage.json`.
  The report and `journey-runner.test.ts` read the fixtures through one module,
  `packages/studio/src/survey/__fixtures__/journeyCorpus.ts`, so a new journey is added there.
  The command is a `vitest run` invocation of one spec
  (`src/test/journeyCoverage.report.test.ts`), not a bare `tsx` script — the manifest's
  editor-step components transitively import Vite-only assets (`?raw`, `?lingui`) that
  `tsx`/Node cannot resolve; Vitest already runs on Vite's own transform pipeline, so
  reusing it avoids a second, Vite-unaware code path onto the same manifest. See that file's
  header comment for the empirically-confirmed failure mode this sidesteps.

## E2E

Playwright specs live under `packages/studio/e2e/`, run against the `playwright`
devDependency of `@keyboard-studio/studio`:

```
pnpm --filter @keyboard-studio/studio test:e2e
cd packages/studio && npx playwright test <spec>     # a single spec
npx playwright install chromium                       # once per version bump
```

E2E stays out of the unit CI lanes (vitest and tsc both exclude `e2e/**`), but CI runs it in its
own **non-blocking** `e2e` job in [ci.yml](../.github/workflows/ci.yml) (`continue-on-error`, not a
required check): it runs inside the `mcr.microsoft.com/playwright` container image (browsers and
system libraries preinstalled — no apt install; see [PR CI budget](#pr-ci-budget)), checks out the
pinned corpus, builds studio's workspace dependencies, installs Chromium, and runs `test:e2e` with
the spec filters listed under
[PR CI budget](#pr-ci-budget) — Playwright's positional args are
file filters, so widening the lane is adding a spec name there. On failure the HTML report and
traces (`playwright-report/`, `test-results/`, CI-only) upload as the `playwright-report`
artifact. Make the job blocking once it has proved stable. All specs import from
`"playwright/test"` — the `playwright` package's test entry; do not add `@playwright/test` as a
second runner package.

### PR CI budget

A pull request's `CI` run must finish in **under 10 minutes; the target is about 5**. The
required gate (`build`, after `fast`) takes about 5.5 minutes, so every other lane has to stay at
or under that. Measured on a 2026-10-30 run (per-test times from the Playwright `list` output):
`boot-smoke` about 48 s, `decision-store-reload` about 21 s, `touch-key-identity` about 4.3 min
(its walk 1 about 50 s), `copy-edit` about 10.6 min, 16.1 min of tests in all. Walks that long
run on the schedule, not on pull requests.

| Where | `e2e desktop` runs | Approx. time |
|---|---|---|
| Pull request | `boot-smoke`, `decision-store-reload`, spec 104 walk 1, and walk 2's Cameroon copy-parity test (`touch-key-identity`, narrowed by `--grep "boot-smoke|decision-store-reload|spec 104 walk 1:|copying sil_cameroon_qwerty"`; one command, so one results summary). The Cameroon test (~1.1 min) joined by #2419: it is the only e2e check of FR-014 copy parity against a real corpus keyboard, and its absence let a walk-2 breakage stay invisible to PRs while main was red for 25+ runs. Walk 2's basic_kbdus repair-list test stays full-set-only (unit-pinned; walk 3 covers the same rows). Walk 1 is currently `test.skip`'d (retired KeyGrid UI) and rejoins automatically when rewritten | about 4 min |
| Nightly schedule (07:17 UTC), push to `main`, `workflow_dispatch`, the nightly dev soak | `boot-smoke`, `copy-edit`, `decision-store-reload`, `touch-key-identity` (all walks), `preview-longpress-popup`, `preview-touch-height`, `docs-code-height` | about 19 min |

- **Playwright container image.** The three e2e jobs (`e2e-desktop`, `e2e-mobile`,
  `e2e-golden`) run in `mcr.microsoft.com/playwright:v1.61.1-noble` with
  `--ipc=host --init` (Playwright's documented recommendation for Chromium in Docker:
  `--ipc=host` keeps Chromium off the container's 64 MB /dev/shm, `--init` reaps zombie
  browser processes). The image ships the
  browsers and their system libraries, so the jobs never run apt: on #2542 the old
  `npx playwright install --with-deps chromium` step stalled 13 minutes while apt fetched
  18.9 MB from the Ubuntu mirror at 24.5 kB/s, taking that PR's CI to ~16 minutes. The
  image tag MUST track the Playwright version pinned in `pnpm-lock.yaml` (1.61.1) — bump
  both in one PR. If they drift, the plain `npx playwright install chromium` step
  downloads the matching browser from the CDN (seconds) instead of failing; each install
  is bounded at 5 minutes (`timeout-minutes: 5` on the standalone steps, `timeout 300`
  on the inline install inside the golden-walk capture step).
- **Path gate.** On a pull request `e2e desktop` is skipped unless the `changes` job's `e2e`
  output is true: any non-markdown change under `packages/studio/` or `packages/glottolog/`, any
  change that turns the `golden` gate on (`packages/engine/`, `packages/contracts/`, `ci.yml`,
  root `package.json`, the lockfile, the golden-walk studio paths), or the `run-all-gates` label.
  Non-PR events always run it. The job is not a required check, so a skip blocks nothing; the
  required checks stay `build` and `km-triage/review`.
- **Failures on the schedule.** The `e2e nightly failure report` job opens (or comments on) one
  open issue titled `Nightly e2e desktop failure (<ref>)` when the full set fails on a non-PR run.
- **Run the nightly set by hand.** Locally:
  `pnpm --filter @keyboard-studio/studio test:e2e --project=desktop boot-smoke copy-edit decision-store-reload touch-key-identity preview-longpress-popup preview-touch-height docs-code-height`.
  On GitHub: Actions, CI, "Run workflow" (`workflow_dispatch`) on the branch.
- **Adding a walk.** Estimate its time first. Under about 1 minute it may join the PR filter list
  in the `e2e-desktop` job; longer goes in the full-set step only.
- Other lanes: `fast` about 3.5 min, `e2e golden-walk` about 2.7 min and `e2e mobile` about
  2.7 min run in parallel with `build`; none is on the critical path.

### Shared helpers

Survey prelude helpers are consolidated in
[packages/studio/e2e/helpers/surveyFlow.ts](../packages/studio/e2e/helpers/surveyFlow.ts) and
updated for the spec 036 language-identify flow (question order changed: `il_language_english`
is now the first question instead of `il_language_autonym`).

- A first-visit welcome-screen gate forces a fresh browser to the WelcomeScreen regardless of
  URL. `seedReturningVisitor(page)` seeds `localStorage["ks.visited"]="1"` via
  `page.addInitScript` before `page.goto` — **new walk specs must call it before navigating.**
- Tab switching goes through one shared step driver, `switchTab(page, route)` — no spec assigns
  `window.location.hash` inline. It selects by `nav a[href="#<route>"]`, never by visible label
  text, because the tab behind the `preview` ROUTE TOKEN is now labelled **Compare**. That token
  deliberately did not change: renaming it would break every existing bookmark and hash
  assertion.
- `selectMenuOption(page, trigger, value)` is the other shared driver — `ui/SelectMenu` portals
  its listbox to `document.body`, so an option is never a descendant of its trigger and a
  `xpath=..`-scoped query hangs until the test's own timeout.

Studio code exposes a flag-gated `window.__ksE2E__` test hook
([packages/studio/src/lib/e2eHook.ts](../packages/studio/src/lib/e2eHook.ts)), active only under
`VITE_E2E=1` or `?e2e=1`.

### Spec status (2026-07-16)

Live and passing:

- [carve.spec.ts](../packages/studio/e2e/carve.spec.ts)
- [copy-edit.spec.ts](../packages/studio/e2e/copy-edit.spec.ts)
- [touch-key-identity.spec.ts](../packages/studio/e2e/touch-key-identity.spec.ts) — spec 104
  T023: guard-station creation walk, Cameroon copy parity + basic_kbdus repair list,
  adapt-with-repair (OSK-verified), Track 2 choice + FR-017 decline suppression. Added
  to the CI `e2e` job's desktop filter list by the spec 104 close-out (walk 1 plus walk 2's
  Cameroon copy-parity test on PRs since #2419, all walks nightly; walks 1/3/4 are currently
  `test.skip`'d pending a TouchBuilderPane rewrite, walk 2 is live); its first lane
  run is the passing verdict.
- [touch-derivation-us1.spec.ts](../packages/studio/e2e/touch-derivation-us1.spec.ts) — spec 035
  US1, bambara import-and-adapt walk
- [touch-derivation-us2.spec.ts](../packages/studio/e2e/touch-derivation-us2.spec.ts) — spec 035
  US2, pid_piaroa reseed walk + the explicit-reseed AS4 variant; rewired onto the shared helpers
  and un-skipped
- [preview-longpress-popup.spec.ts](../packages/studio/e2e/preview-longpress-popup.spec.ts) —
  top-row longpress popup paints above the OSK box in the Touch gallery
  preview (Matthew's 2026-11-11 report: `#osk-host-frame` overflow:hidden
  clipped it). Full-set only (nightly / push to main), ~2 min walk.
- [preview-touch-height.spec.ts](../packages/studio/e2e/preview-touch-height.spec.ts) —
  Touch gallery Mobile KB keys stay roughly square at desktop width (Matthew's 2026-11-11
  report: the phone profile's pinned 290px height squashed the keys at a ~1000px pane).
  Full-set only (nightly / push to main), ~3 min walk at 1920x1080.
- [docs-code-height.spec.ts](../packages/studio/e2e/docs-code-height.spec.ts) —
  Documentation step Code mode Monaco fills the page height at desktop width
  (Matthew's 2026-11-11 report: the code view is only a few lines tall, a short
  strip that does not fill the page). Full-set only (nightly / push to main),
  ~6 min walk at 1920x1080.
- [tab-roundtrip.spec.ts](../packages/studio/e2e/tab-roundtrip.spec.ts) and
  [compare-isolation.spec.ts](../packages/studio/e2e/compare-isolation.spec.ts) — spec 057's two
  gating specs, written and recorded RED against the pre-fix tree before the fix landed
  ([evidence](../specs/_archive/057-bulletproof-navigation/evidence/gating-red.md))
- [decision-deeplink.spec.ts](../packages/studio/e2e/decision-deeplink.spec.ts) and
  [footer-progress.spec.ts](../packages/studio/e2e/footer-progress.spec.ts) — decision-deeplink
  retargeted at attribution's `il_author_name` per #2521 (2026-11-07); the track question
  was removed by #2568, so the spec's old target is gone.
- [convenience-loanwords.spec.ts](../packages/studio/e2e/convenience-loanwords.spec.ts) — Bafut
  copy-track walk; the convenience question must offer its loanword-only letters (strict
  `driveConvenienceStep`). Manual/local only, not in the CI `e2e` job

Production-build only (its own config, not part of the dev-server lane):

- [ldml-compile-trial.spec.ts](../packages/studio/e2e/ldml-compile-trial.spec.ts) — spec 108 FR-070
  trial. Compiles a touch-bearing profile-46 export in the built bundle and compares its message
  codes with the CI harness. Build first, then run
  `npx playwright test --config playwright.trial.config.ts` from `packages/studio` (serves `dist/`
  with `vite preview` on 5274; the default config ignores it).

Skipped, each with an un-skip recipe at the top of its file:

- [touch-key-add-remove.spec.ts](../packages/studio/e2e/touch-key-add-remove.spec.ts) — spec 063
  T112 / SC-006. Written in full against the real test ids, but blocked until `TouchGallery.tsx`
  actually mounts the Phase 8 add/remove surfaces — it calls neither `useKeyCommands` nor
  `RemoveKeyDialog` today.

## Standalone utilities

`utilities/*` is deliberately kept out of `packages/*` so it doesn't trip `pnpm -r`. Run these
with `tsx` (see each tool's tsconfig) — except the plain-node ones (`spec-trace`,
`crowdin-diagnose`, `content-i18n-normalize`, and the `*-lint` checkers), which run under bare
`node`. Do not treat them as built workspace packages.

Inventory: kbgen, corpus-mine, supportability-scanner, smoke-artifact, spec-trace, km-triage-app,
Template Cleanup, crowdin-diagnose, content-i18n-normalize, facet-index + facet-index-lint,
welcome-sweep, nfd-tolerance-corpus, roundtrip-probe. (hermes was archived out of tree 2026-10-14:
`~/workspace/archives/keyboard-studio-utilities-2026-10-14/`.)

### smoke-artifact

Manual pre-submission artifact producer (issue #54); not a CI gate; run when a
KD-loadable zip from a pinned base is needed outside the browser
(`pnpm --filter smoke-artifact run gen`, drives the real scaffolder → zip
pipeline against the local `../keyboards` clone).

### spec-trace

Two halves over the same corpus:

- **Drift** — `node utilities/spec-trace check | report | acknowledge <id>` hashes each tracked
  unit (`spec.md` sections, `specs/NNN/spec.md`, `docs/architecture.md`, `docs/archive/lens-model.md`)
  and flags un-acknowledged changes. `check` never exits non-zero; drift is a backlog item.
  Both `check` (auto-filed issue bodies) and `report` (a "Steps covered" coverage summary) join
  a drifted/tracked unit to the manifest steps and question modules that declare it as a
  `specRef` (spec 031) — read from `packages/studio/src/steps/manifest.specref.json`, a flat
  `{ [stepId | questionId]: string[] }` artifact regenerated on every `pnpm test` run by
  `packages/studio/src/test/generateManifestSpecRef.test.ts` (a vitest hook, not a bare
  `tsx` script — `manifest.ts` pulls in editor components that use Lingui `<Trans>` macros,
  which only resolve through Vite's transform pipeline). Missing or stale, spec-trace logs a
  `[WARN]` and continues — the artifact is optional for backward compatibility (FR-010);
  spec-trace never imports `packages/studio` TS directly (FR-007).
- **Ack routing** — Acknowledgement PRs (the `docs/spec-trace.json` change from
  `acknowledge <id>`, on its own or cherry-picked verbatim) target `main`, never
  `dev`. `dev` picks an ack up on its next merge from `main`. This is a carve-out
  from dev-first integration, not a contradiction of it: feature work still
  integrates through `dev`, but the trace is a registry adjudicated from `main` —
  the checker files and closes drift issues from the tree it runs on, and its
  issue sync runs only on main-tree runs, so an ack that lands only on `dev` is
  invisible to `main` and the drift is re-filed under a new number. That cycle
  has already run once: #2136 (specs/102) was auto-closed by a dev-tree run
  after PR #2194 landed its ack on `dev`, then re-filed from `main` as #2209.
- **Search** — `pnpm run spec-search "<query>"` runs BM25 retrieval over `specs/**` + `docs/**` +
  root `spec.md`/`README.md`, returning heading-level chunks with a `file:line` anchor. See
  [Searching the corpus](#searching-the-corpus) below.

### nfd-tolerance-corpus

`pnpm run nfd-tolerance-corpus` (== `node utilities/nfd-tolerance-corpus/run.mjs`) runs the real
NFC/NFD context-tolerance transform over every keyboard in the sibling `../keyboards` corpus,
recompiles and re-simulates each result, and buckets the keyboard by **measured outcome** — no
gap, gap fixed, gap remaining, regressed/corrupted, failed to compile, or refused by a named
internal gate. It measures **input** equivalence only; it never scores a change to what a
keyboard outputs. A whole-corpus sweep takes roughly eight minutes and writes a JSON report to
the gitignored `utilities/nfd-tolerance-corpus/reports/`; `--keyboard <id>` and `--limit <n>`
narrow it.

Two things set it apart from its neighbours here. It boots through Vite's SSR module runner
(`run.mjs`) rather than `tsx`, because the engine's simulator reaches vendored KeymanWeb
sources that esbuild cannot transpile file-by-file. And it strips `&LAYOUTFILE` itself before
compiling, working around an engine defect that would otherwise report a compile failure for
~92% of the corpus. Its test suite (`pnpm run test:nfd-tolerance-corpus`) is hermetic —
vendored pre-fix/post-fix fixtures for the two keyboards a human hand-fixed for this bug,
`haroi` and `sil_kcho`, plus pure classification unit tests. The full sweep is the CLI, never a
test. Detail: [utilities/nfd-tolerance-corpus/README.md](../utilities/nfd-tolerance-corpus/README.md).

`--mode normalization-step` verifies the spec 086 normalization step instead: typed output
unchanged, every pasted NFC/NFD probe passing, compile diagnostics unchanged. It writes the
committed record [docs/context-normalization-verification.json](context-normalization-verification.json),
keyed by source hash. `--jobs <n>` parallelises, `--incremental` re-simulates only keyboards
whose source or generator version changed, `--budget-minutes <n>` caps each keyboard, and
`--check` (run in CI after the corpus gate) fails on any stale or missing record without
simulating.

### facet-index

[spec 070](../specs/070-keyboard-facet-index/) scans the sibling `../keyboards` corpus (the
`keyboard-studio/keyboards` fork) and emits the offline, deterministic
`docs/keyboard-facet-index.json` (+ `.md` companion) — a per-keyboard facet index.

- 036 landed the `script` facet.
- [Spec 037](../specs/037-facet-classifiers/) added `strategy-fingerprint` and `target-mix`.
- [Spec 041](../specs/041-construction-facet-classifiers/) added the thirteen **construction**
  classifiers — nine desktop `.kmn`/script facets + four `.keyman-touch-layout` facets — riding
  a shared shell (`cause-predicates.ts`, `measurement.ts`, the `.keyman-touch-layout` reader
  `touch-layout.ts`) plus the per-script input-facet derivation `display-difficulty.ts`
  (block-age from a pinned `DerivedAge.txt` join; feeds `content/facets/orth/display-difficulty.yaml`,
  validated by `facet-lint`).
- [Spec 043](../specs/043-base-selection-facets/) added the thirteen **base-selection &
  strategy** classifiers — four strategy-selector (`primary-strategy`, `added-char-count`,
  `platform-coverage`, `font-dependency`), four writing-system-matching
  (`diacritic-mechanism`, `combining-mark-repertoire`, `spare-key-budget`,
  `orthography-coverage-ratio`), and five eligibility/enricher (`license-fork-eligibility`,
  `directionality`, `script-family`, `declared-bcp47-tags`, `package-completeness`) — riding a
  shared `.kps`/LICENSE reader (`kps-reader.ts`) and three pinned datasets under `data/`
  (`cldr-exemplars.json`, `known-licenses.json`, `iso15924-script-family.json`).
  `script-family` is the durable guard `combining-mark-repertoire` keys on.
- [Spec 040](../specs/040-desktop-base-layout-fallthrough/) taught the `script` classifier to
  fold **desktop base-layout fall-through** — an un-named base-layer physical key falls through
  to the OS default (`kbdus`, pinned in `utilities/facet-index/data/base-layouts.json`), so its
  Latin char surfaces as a distribution-only sliver (recorded in `notes`, never a dominant
  flip); the fold is tool-local (no `buildProducedSet`/IR/codec change).

Classifiers live flat under `utilities/facet-index/*-classifier.ts`, registered as
`{ classify, fallback }` pairs in `DEFAULT_CLASSIFIERS` keyed by facet id. A facet YAML can land
ahead of its classifier (e.g. spec 039's construction facets); the default build fails loud on
such a def, and `--classified-only` builds the artifact scoped to facets that have a classifier
(how the shipped index is built today). `facet-index-lint` is its plain-node artifact validator,
wired into `pnpm lint`.

### welcome-sweep

[Spec 080](../specs/080-documentation-completeness/)'s offline SC-002 sweep
([utilities/welcome-sweep/README.md](../utilities/welcome-sweep/README.md)). Walks every
folder-convention base (`release/<x>/<id>/source/welcome/`) in the sibling `../keyboards`
checkout, runs the real loader welcome resolution and the real descriptor writer against it
from the **engine dist**, and asserts the welcome page and every `.kps`-listed image are carried
and listed as `welcome\…`. Plain node; build the engine first:

```sh
pnpm --filter @keyboard-studio/engine build
node utilities/welcome-sweep/run.mjs [--verbose] [--only <id>] [--limit N]
```

Not in the default CI lane (corpus dependency). Run it after touching the loader's welcome
resolution, the descriptor `<Files>` list, or the projection's welcome-folder write.

### kbgen

**Frozen reference implementation** of the first-principles placement seeder, lives in
`utilities/kbgen/`. A standalone TypeScript/ESM CLI (ported from the original CommonJS
prototype, #132) that derives data-driven character placement (which key, which mechanism)
from pinned Unicode/CLDR signals and emits a placement map that conforms to the
`packages/contracts` `PlacementMap` type via its `toPlacementMap` adapter.

Classification (km-lead ruling, 2026-10-14): kbgen is the intended filler of contracts'
non-corpus `PriorSource` seam (`unicode-decomp` / `confusable` / `phonetic`) — its landing
zone is a future Phase C placement step, **not** pending integration work. The integration
epic (#130–#135) is closed: the #131 gate ratified D-INT-1…4 (PlacementMap as a contracts
type, corpus extraction as an engine post-pass, kbgen's scope fixed at S-01/S-08 of the
§7.3 catalog, `data/supplement.json` content-owned). It is also a **CI canary**: CI runs
`pnpm run test:kbgen` explicitly because kbgen imports engine `src/` internals by relative
path (spec 044 FR-015: one exemplar path repo-wide) and nothing else typechecks it — an
engine rename would otherwise break it silently. Character names/decompositions read
the shared repo-wide `lib/ucd/UnicodeData.txt` pin (`scripts/ucd-version.json`, Unicode
17.0.0) — owner ruling 2026-12-21 (PR #3136), reversing the earlier separate-pin policy:
one Unicode version repo-wide, so a `lib/ucd` bump moves kbgen placements with it and
must include a kbgen placement re-check (`pnpm run test:kbgen`). Confusables stays
vendored and pinned separately at Unicode 16.0.0 (`utilities/kbgen/data/SOURCES.json`).
Design record: [utilities/kbgen/INTEGRATION.md](../utilities/kbgen/INTEGRATION.md).
Do not treat it as a built package.

## Searching the corpus

`specs/**` + `docs/**` is ~5.4 MB across ~430 markdown files. Reading a whole `spec.md` to find
one requirement costs ~3k tokens; a budgeted search costs ~300.

```
pnpm run spec-search "remove key confirmation dialog"
pnpm run spec-search "kmp package output" --limit 8 --budget 3000
pnpm run spec-search "touch layout" --scope specs/063-touch-key-editor
pnpm run spec-search "layer A validity" --json
```

- Scans at query time (~250 ms cold, no index file), so results always reflect the working tree
  including uncommitted edits.
- Every hit carries `path:line` plus its heading breadcrumb. **Use the anchor** — if a snippet
  isn't enough, `Read` that file at that offset rather than opening the whole thing, or the
  search has cost tokens instead of saving them.
- Hits inside a spec-trace tracked unit are annotated with that unit's review status, e.g.
  `[partial, drifted]`.
- `--budget` is a hard cap on printed bytes (default 2048, minimum 256), enforced by dropping
  trailing hits; the header reports actual-of-budget every run. `CLAUDE.md` is excluded from the
  corpus — it is already in context, so a hit there would spend budget on text you can see.
- `specs/_archive/**` (retired feature docs) is skipped unless `--scope` starts with
  `specs/_archive`, so shipped specs' working docs don't crowd out live ones. The root `.ignore`
  does the same for ripgrep-based search.

## Unattended spec-kit rounds

After specify and clarify, `scripts/speckit_rounds.py` drives the rest of a feature (plan, tasks,
then one `tasks.md` phase at a time) with **one fresh `claude -p` session per round**. Each
round runs the `speckit-round` skill
([.claude/skills/speckit-round/SKILL.md](../.claude/skills/speckit-round/SKILL.md)). The
driver keeps no chat context. Between rounds it reads state from `.spec-context.json` and the
`tasks.md` checkboxes.

```
python3 scripts/speckit_rounds.py specs/086-context-normalization-group --dry-run
python3 scripts/speckit_rounds.py specs/086-context-normalization-group --max-budget-usd 20
```

- **Where rounds run.** Each round runs in the worktree whose branch is named for the feature
  (`NNN-slug`, or `*/NNN-slug`). That branch must contain the skill: merge `main` into it
  first, or the driver refuses to start.
- **Commits per phase.** Each implement round runs the phase's gates, then commits and pushes
  that phase on the feature branch with an explicit `HEAD:refs/heads/<branch>` refspec. A red
  phase ends the round `BLOCKED` with nothing pushed.
- **Spec-folder sync.** After every round the driver commits and pushes `specs/<feature>/`
  alone (`scripts/speckit_git.py`). Round logs in `specs/<feature>/rounds/` stay local.
- **When it stops.** The driver stops when the pipeline is complete, when a round ends
  `BLOCKED`, after two rounds with no recorded progress, or at `--max-rounds` (default 25).
- **The last round** runs implement's wrap-up, which fires the `after_implement` hooks (km-lead
  review, km-archivist PR). Nothing ever merges.
