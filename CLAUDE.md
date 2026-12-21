# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

This file is loaded into **every** session, so it holds only what you need *before* you know
what to look up: the gates, the cross-cutting invariants, and where everything else lives.
Reference detail lives in [docs/tooling.md](docs/tooling.md) (build/test/lint/E2E),
[docs/packages.md](docs/packages.md) (what each package owns), and
[docs/architecture.md](docs/architecture.md) (how they compose). Search those rather than
reading them.

## Finding things

The spec corpus is ~5.4 MB across ~430 markdown files under `specs/**` and `docs/**`. **Search
it; don't read it.**

```
pnpm run spec-search "remove key confirmation dialog"
pnpm run spec-search "touch layout" --scope specs/063-touch-key-editor --limit 8
```

Every hit returns `path:line` plus its heading breadcrumb, annotated with the spec-trace review
status of the unit it came from. If a snippet isn't enough, `Read` that file **at that offset** —
opening the whole file spends the tokens the search just saved. Output is byte-capped (default
2048; `--budget` to change). Details in [docs/tooling.md](docs/tooling.md#searching-the-corpus).

**Retired specs.** `specs/_archive/**` holds the full working docs of shipped features. Don't
Read them by default: start from `specs/NNN-slug/AS-BUILT.md` (or `contracts.md`); the code is
the truth. `spec-search` skips the archive unless `--scope specs/_archive/...` names it, and the
root `.ignore` keeps ripgrep (Grep/Glob) out of it; search it explicitly only when the task is
historical.

For keyboards specifically, [docs/keyboard-index.md](docs/keyboard-index.md) is the phonebook —
see below.

## Commands

Package manager is **pnpm 9**, Node **≥ 22.19.0** (hard floor — an older Node makes `lingui`
subcommands exit 0 having done nothing). Run from the repo root unless noted; scripts are in
the root `package.json`.

Two things that will bite you:

- **Never run bare `vitest` at the repo root.** The root `vitest.config.ts` intentionally has an
  empty `include`; tests only resolve through each package's own config. Suites outside the
  workspace (`/api`, the i18n utilities, spec-trace) each need their own invocation — see
  [docs/tooling.md](docs/tooling.md#running-a-subset-of-tests).
- **`prebuild` is not optional for a clean checkout.** `pnpm build` runs it automatically, but a
  bare `tsc -b` inside a package will fail without it. It fetches pinned upstream data
  (langtags, SLDR, CLDR, Glottolog) and codegens several artifacts — regenerate them, never
  hand-edit. See [docs/tooling.md](docs/tooling.md#prebuild).

`pnpm lint` chains ESLint, `depcruise`, and plain-node checkers (crew files, facet records,
the facet index, adaptation catalogs, both i18n tiers, test antipatterns, the standards index).
[CODING_STANDARDS.md](CODING_STANDARDS.md) lists every standard with the check that enforces it
— **a new lint rule lands with its line there**. `pnpm run standards-lint` fails on a cited
check that doesn't exist and on an uncited dependency-cruiser rule or `pnpm lint` step; a new
ESLint block is on the author to list.
Run `pnpm crew-lint`
after touching any `.claude/**/km-*` file — every drift class it catches has shipped before.
Full list: [docs/tooling.md](docs/tooling.md#what-pnpm-lint-actually-runs).

A `pre-push` hook (installed by `pnpm install`) runs `pnpm lint` before any code push; never
`--no-verify` it. Run the full `pnpm lint` yourself before marking a PR ready — a green subset
(one linter, the touched tests) has missed failures before. See
[docs/tooling.md](docs/tooling.md#pre-push-lint-guard).

## Repository status

Day-1 contract is locked; the engine and studio are built out. `contracts` is the dependency
root. Per-package detail: [docs/packages.md](docs/packages.md).

**Check a package's actual exports before referencing it** — some spec targets are not realised
as written. Notably the `@keymanapp/kmn-validator` package has not been extracted; Layer A/B
validation lives in `engine/src/validator`.

## Source of truth

- **[.specify/memory/constitution.md](.specify/memory/constitution.md)** — Constitution v2.0.0
  (ratified 2026-10-14). Authority is **by topic** (its precedence table): pattern contract =
  the contracts type + spec 005; state/storage/order = Constitution Arts III/IX; a feature's
  behaviour = its spec, once shipped its AS-BUILT + the code; criteria = the data in
  `packages/contracts/data/criteria.json`; product rulings = the recorded ruling.
- **[spec.md](spec.md)** — the v2.0.0 design document, now **historical**: superseded as an
  authority by the constitution's precedence table. Its still-load-bearing sections are cited
  from [docs/architecture.md](docs/architecture.md) and the specs that implement them; the hybrid
  workflow is composed in [docs/workflow-model.md](docs/workflow-model.md).
- **[docs/adr/](docs/adr/README.md)** — rulings that bind more than one feature. A recorded
  ruling beats spec text; one that binds beyond its own spec is recorded here in the same PR, and
  every `/speckit-plan` checks itself against the index (Decisions & Vocabulary Check).
- **[docs/spec-signoff.md](docs/spec-signoff.md)** — historical review-cycle log and decision
  summary (D1–D9); it governs nothing. Read it to see *why* a spec section reads the way it
  does before proposing changes.
- **[README.md](README.md)** — external-facing description. Keep it accurate and lean; the
  package inventory and build commands live in `docs/`, not there.
- **`strategy tree/strategies.md`** — **deleted** (it was a superseded stub pointer). Its content merged into **spec.md §7** (extracted to
  [specs/007-strategy-selection/](specs/007-strategy-selection/)). §7.1/§7.2/§7.3 and the §7.5
  validation table are mutually consistent by design — keep them that way across any edit; the
  table is a self-consistency regression suite with two documented v1.1 gaps (EuroLatin, IPA).

The spec embeds external docs by reference (§19): `docs/KM-Questionnaire.md`, `docs/lint.md`,
`docs/criteria.md`, `docs/archive/making-a-template.md`.

### Contract source-of-truth chain

The `Pattern` / `Criterion` contract exists in several representations. This is their authority
order, so edits land in the right place:

- **Canonical types:** `packages/contracts/src/pattern.ts`, `criteria.ts`. The TypeScript *is*
  the contract.
- **Runtime mirror:** `packages/contracts/src/schemas.ts` (zod). Bound to the canonical types by
  **compile-time drift guards** — the one *machine-enforced* link: change a type and its schema
  must change in the same commit or the build fails. Engine/studio loaders consume
  `RawPatternSchema` via `@keyboard-studio/engine/pattern-schema` (re-export, not a copy).
- **Prose spec:** [specs/005-pattern-schema/spec.md](specs/005-pattern-schema/spec.md) (§5,
  extracted). The Day-1 reference — illustrative, may lag the code's non-breaking optional
  fields; not a second source.
- **Criteria data + count:** `packages/contracts/data/criteria.json` is the data; the per-band
  recompute lives in `criteria-summary.md`. The current count (206; 40/122/34/10) is
  **descriptive and expected to grow**. Tests enforce schema-validity of every row and the
  four-band partition invariant (sum of band counts === total, no orphans) — **not** the literal
  cardinality. Prose mentions cross-link rather than re-derive.

### Keyboard phonebook

When you need to locate or look up a keyboard this project references — by name, language,
author, or where its source lives on disk — consult
[docs/keyboard-index.md](docs/keyboard-index.md) **first**. It maps each acknowledged keyboard to
its BCP47 languages, author, and relative path.

The keyboards themselves live in the sibling `../keyboards` checkout, not in this repo. That
checkout tracks the [keyboard-studio/keyboards](https://github.com/keyboard-studio/keyboards)
fork (a stable mirror of `keymanapp/keyboards`) — the project's canonical corpus for
deterministic tests and facet-index builds. Point `../keyboards` at that fork's `master`, not
upstream, or corpus-calibrated tests (e.g. the recognizer `basic_kbdfr` fixtures) will drift.

**Keeping the phonebook current is mandatory.** It indexes only keyboards already referenced, so
whenever you introduce, cite, or otherwise reference a keyboard not yet in the table, you MUST
add its row in the same change (read the keyboard's `<id>.kps` for name, BCP47 languages, and
author — see the "Keep this current" recipe in that file). Treat a stale phonebook as a defect.
One exception: whole-corpus listings such as
[docs/design-notes/keyboard-grouping.html](docs/design-notes/keyboard-grouping.html) do not
need a row per keyboard (details in the recipe).

## Architecture invariants

Authority is by topic (Constitution v2 precedence table);
[docs/architecture.md](docs/architecture.md) composes the as-built system against the code. These are the
cross-cutting invariants you cannot see by reading any single file — honour them, and surface
deviations rather than inventing new ones.

- **Codec / `KeyboardIR` is the spine of the engine.** `engine/src/codec` parses `.kmn` into a
  typed `KeyboardIR` (`parse.ts` / `tokenize.ts`), emits it back (`emit.ts`), and round-trips
  (`roundtrip.test.ts`). Scaffolding, import, validation, and mutation all operate on the IR, not
  on raw `.kmn` text — e.g. `scaffold()` is `parse → scaffoldIR → emit`. Constructs the codec
  can't model are preserved as opaque `RawKmnFragment` nodes (type defined in
  `@keyboard-studio/contracts`; reasons catalogued in `engine/src/codec/opaque-reasons.ts`),
  never silently dropped. A starting point the codec can't parse fails the whole scaffold (no
  try/catch around `parse()`), so "codec-clean" matters when choosing a keyboard to copy.
- **Working-copy spine (spec v1.3.0).** A single persistent working copy is instantiated when the
  user picks a keyboard — Track 1 `instantiateFromBase` (copy/adapt) or Track 2
  `instantiateFromExisting` (import). Every step mutates that one copy; it is serialized only at
  output. On a keyboard opened for update, each change is instead written to the files when it is
  applied, and decisions are a record only (constitution Art III; spec 111 FR-041..FR-050). See
  [docs/workflow-model.md](docs/workflow-model.md).
- **Validator layering (spec §10).** Three layers — Layer A validity + Layer B style + Layer C
  hygiene; Layer A is 9 TS-portable checks + 5 WASM-only (spec §10 has the per-check `kmcmplib`
  source references). **In code:** Layer A/B — plus the Layer A' import-fidelity checks I1–I6
  (`engine/src/validator/layer-a-prime.ts`, `index-import-fidelity.ts`) — live in
  `engine/src/validator`; Layer C is `@keymanapp/keyboard-lint`.
- **Single 300 ms debounce cycle (decision D3).** In the studio, the TS-check and the WASM
  `kmcmplib` oracle run as concurrent microtasks within one debounce cycle. Do not introduce a
  second debounce timer. **Scope:** D3 governs the *validation* cycle — anything that produces
  diagnostics from the working copy. It does not reach persistence or network-sync timers (e.g.
  `AUTOSAVE_DEBOUNCE_MS` and `CLOUD_SYNC_DEBOUNCE_MS` in
  [packages/studio/src/lib/draftPersistence.ts](packages/studio/src/lib/draftPersistence.ts)),
  which race nothing and emit no diagnostics. A new timer needs D3 sign-off when it validates;
  not when it merely saves.
- **Virtual FS (spec §11).** All authoring happens in an in-memory FS mirroring the
  `keymanapp/keyboards` layout; serialized at output to an installable `.kmp` (the primary
  download) or a source `.zip` (`engine/src/output`), or committed via GitHub OAuth fork+PR. The
  studio never writes to host disk during authoring. **Compiled artifacts are staged on the
  download path only** ([packages/studio/src/lib/buildOutputBundle.ts](packages/studio/src/lib/buildOutputBundle.ts)),
  never inside the shared projection — the PR paths read that same projection, and a community PR
  must not carry `build/` output or a `.kmp` (criteria SS1). `buildKmp` likewise stages into a
  clone, so the caller's VFS is never mutated.
- **Co-located Vercel functions under `/api` must stay bundle-safe.** The serverless functions
  (`rewrites` in [vercel.json](vercel.json)) live outside the pnpm workspace but reach
  `utilities/oauth-backend/src` by relative path, so their whole reachable module graph gets
  traced into a **function bundle** rather than resolved as a workspace build. **A module in that
  graph must not import a `@keyboard-studio/*` package as a value** — the contracts barrel
  re-exports data modules that load JSON from `packages/contracts/data/`, a path outside the
  emitted `dist/` that does not survive bundling. This fails at ESM *module load*, so the handler
  never runs and every route returns a platform-level `FUNCTION_INVOCATION_FAILED` (text/plain)
  instead of a JSON error — an outage, not a degraded response. `import type` is erased and
  always fine; when a *value* is genuinely shared, copy the literal locally behind a compile-time
  drift guard (see `GITHUB_OAUTH_CLIENTS` in
  [utilities/oauth-backend/src/schemas.ts](utilities/oauth-backend/src/schemas.ts)). Enforced by
  [api/bundle-safety.test.ts](api/bundle-safety.test.ts); `/api` is outside `pnpm -r`, so it runs
  via its own CI step.
- **Two teams (spec §12).** Engine owns the SPA, scaffolder, compiler service, validator, output
  paths. Content owns the pattern library, survey text, gallery ordering, LLM prompts, and
  criteria triage. Respect the split when picking up work.
- **Standalone utilities.** `utilities/*` is deliberately kept out of `packages/*` so it doesn't
  trip `pnpm -r`. Do not treat them as built workspace packages. Inventory and run instructions:
  [docs/tooling.md](docs/tooling.md#standalone-utilities).

## Pattern schema is a contract

The `Pattern` TS interface in spec §5 is the Day-1 contract. Treat its field names, types, and
`{{slotId}}` placeholder syntax as locked. Per the revision policy (§17):

- Prose section edits — single-reviewer approval.
- `Pattern` schema field renames/type changes/removals — major version bump of
  `packages/contracts` + joint engine+content session.
- Reopening a resolved decision (D1–D9, §14) — explicit revision request citing original decision
  and new evidence; **not** informal.

**If a task seems to require schema-breaking changes, surface this to the user before editing —
don't change the schema silently.**

## Out of scope for v1 (do not implement)

Spec §16. CJK and Ethiopic reorder patterns, LDML as an emission format (the secondary LDML
export of spec 108 is in scope), mobile-app integration, hosting,
multi-language `welcome.htm` variants, `.kpj.user` management, touch-first authoring (Decision
6). The v1.1.0 amendment removed "editing existing keyboards" — single-source adaptation is now
in scope. Still out of scope: multi-source merge, survey-editing opaque IR fragments
(`RawKmnFragment`), and byte-identical round-trip.

The Three-group routing (§9) explicitly renders a "not yet supported" stub for CJK/Ethiopic — do
not silently empty the gallery.

## KM crew

A specialist pipeline coordinated by **`/km-lead`**. Agent definitions live in
`.claude/agents/km-*.md`. The only slash commands are `/km-lead`, `/km-triage`, and
`/km-archivist` (`.claude/commands/`). **The full
roster — who does what, when to invoke each — is
[.claude/agents/km-README.md](.claude/agents/km-README.md).**

**Crew-file edits are gated by `pnpm crew-lint`.** Run it after touching any `.claude/**/km-*`
file.

### The one skill: `/km-lead`

`/km-lead` is the **only** KM crew member invoked as a Skill. It loads a team-lead playbook into
the **main session's** context; the main session then adopts the lead role, plans the work, and
spawns all other specialists as Agent subagents. It is not itself a subagent.

Use `/km-lead` when starting any coordinated team task. For brief one-off tasks that need a
single specialist, spawn that role as an Agent `subagent_type` — the other roles are
**always** Agent subagents, never skills.

km-lead writes a `dispatch_plan` YAML block before every cycle so the user can see what's about
to fire, then calls the Agent tool to execute it in the same response. Independent specialists in
the same cycle run in parallel.

### Branch policy

One feature branch per km-lead cycle. Convention: `km/<short-task-slug>`.

- Open the branch at cycle 1. State it in the dispatch_plan `branch:` field.
- All specialist commits during the cycle target that branch.
- `km-archivist` opens a PR against `main` at cycle close with `closes #N` or `refs #N` per the
  policy below.
- **Direct-to-main is not available.** An active ruleset requires a pull request on the default
  branch, so a direct push is rejected by the server no matter who authorizes it — see
  [the commit and push cadence](#commit-and-push-cadence-for-multi-phase-specs) for what the
  rulesets enforce. Landing work on `main` means opening a PR.

When in doubt, branch. Pushing that branch needs no permission — see the cadence section above.

### Issue closure policy

Before writing `closes #N` or `refs #N`, reconcile the issue's acceptance-criteria checkboxes
against what actually shipped — the procedure is the `issue-closure` skill. Never check a box you
haven't verified; **silent** partial closures are the bug.

## Spec-kit (spec-driven feature loop)

[spec-kit](https://github.com/github/spec-kit) provides the **per-feature** generative loop that
sits *below* the monolithic [spec.md](spec.md). Installed in `.specify/` (templates, scripts,
`memory/constitution.md`) with skills under `.claude/skills/speckit-*`. The CLI version is pinned
in [scripts/spec-kit-version.json](scripts/spec-kit-version.json) — re-run `specify init --here`
only after deliberately bumping that pin.

**Workflow:** `/speckit-specify` (+ `/speckit-clarify`) → `/speckit-plan` (Constitution Check) →
`/speckit-tasks` → `/speckit-taskstoissues`, then `/km-lead` dispatches the crew against the
tasks. `/speckit-analyze` runs as a `km-doc`/`km-synthesis` review check before
`/speckit-implement`.

`.specify/memory/constitution.md` (v2.0.0) states the locked gates so `/speckit-plan`'s
Constitution Check enforces them mechanically. On any conflict its **precedence-by-topic**
table decides; [spec.md](spec.md) and [docs/spec-signoff.md](docs/spec-signoff.md) are
historical and govern nothing.

### Commit and push cadence for multi-phase specs

**Successes are committed and pushed by default — don't ask first.** A spec with more than one
phase gets one commit per phase, pushed to its feature branch as that phase's gates go green.
Don't accumulate several phases in a dirty tree waiting for the whole feature to land; a green
phase is a checkpoint worth getting off the machine.

That default is safe because `main` cannot be reached by accident. Two **active rulesets** guard
the default branch — rulesets are the current mechanism, and the legacy
`repos/{o}/{r}/branches/main/protection` endpoint reports "Branch not protected" for this repo,
which is misleading; query `repos/{o}/{r}/rulesets` instead:

- **`main: PR + review`** — a pull request is required, so nothing lands on `main` by direct push.
- **`main: CI + integrity`** — `build` and `muse-triage/review` must pass, and `non_fast_forward`
  plus `deletion` are blocked, so `main` can be neither force-pushed nor deleted.

The branch-and-PR pair is therefore the failsafe: pushing a feature branch cannot endanger `main`.

**What this default covers, and what it does not.** It authorises committing and pushing to the
**feature branch**. It does not authorise:

- **Merging a PR.** `required_approving_review_count` is **0**, so the rulesets would let a PR
  merge with no human approval — CI is the gate, review is not. That makes the merge a
  deliberate human decision; never merge unasked.
- **Force-pushing or rewriting already-pushed history**, on any branch.
- **Direct-to-main**, which the ruleset blocks regardless.

- **One commit per phase**, its message naming the tasks it closes (`spec 0NN TNNN-TNNN`) and,
  where two tasks share the same hunks, saying why they landed together.
- **Out-of-scope work that unblocks the spec** — repairing a shared test helper, say — gets its
  **own** commit, so it can be reverted or cherry-picked independently of the feature.
- **Push explicitly**: `git push -u origin <branch>`. Check the upstream first. A branch cut
  straight from `origin/main` *tracks* `origin/main`, so a bare `git push` targets **main** —
  verify with `git rev-parse --abbrev-ref --symbolic-full-name '@{u}'` before pushing.
- **A phase whose gates are not green is not a success.** Commit what is genuinely done, leave
  the failing task's checkbox unchecked, and record the diagnosis in the commit message — a
  finding that lives only in a chat transcript is lost.
- `tasks.md` checkboxes and `.spec-context.json` are progress records: they land with or after
  the work they describe, never ahead of it.

### Section extraction — don't shred the architecture

**Once a feature ships, its AS-BUILT + the code are authoritative for its behaviour
(Constitution v2 precedence); an extracted `specs/NNN-<slug>/` folder governs its section
while the feature is live.** Only *feature / contract* sections extract — the
**architecture-core** topics (§4, §5a, §9, §10, §11, §12/§13) are governed by the
constitution's Articles and composed in [docs/architecture.md](docs/architecture.md), not
by [spec.md](spec.md). Numbering rules, the extracted-so-far list, and the
spec-trace vs. `/speckit-analyze` drift split are in the `spec-extraction` skill — load it before
extracting a section or creating a new `specs/NNN`.

**Open PRs claim numbers before `main` sees them** — `spec-number-lint` only scans merged folders,
so check `gh pr list --state open --json number,title,headRefName` before picking an `NNN`. Do
**not** install spec-kit's "Spec Trace" community extension — it duplicates `utilities/spec-trace`.

## Conventions

- Windows environment: no emoji in console output (global CLAUDE.md rule). Use `[OK]`, `[ERROR]`,
  `[WARN]`.
- File references in user-facing text use markdown links (`[spec.md](spec.md)`), not backticks.
- **Keyboard vocabulary** (Keyman's terms; the full glossary is
  [docs/design-notes/keyboard-vocabulary-glossary.md](docs/design-notes/keyboard-vocabulary-glossary.md)). The
  **base keyboard** is the OS layout Keyman runs on top of, which supplies the fallback character
  for every keystroke a Keyman keyboard doesn't handle. The keyboard Track 1 starts from is the
  **copied keyboard**. The **starting point** is what the working copy was instantiated from: the
  copied keyboard in Track 1, the current released version in Track 2. Never call the copied
  keyboard the base keyboard. Code identifiers follow the same split: the starting-point family
  is `start*` (`startIr`, `startVfs`, `startKeyboard`, `StartKeyboard`, `startBrowser`), and the
  Keyman-base family is `base*` for key/layout positions on the OS layout (`baseKey`, `baseLayout`,
  `referenceBaseLayouts`). A few persisted wire names predate the rename and are kept deliberately
  (the decision id `base-keyboard`, the step id `choose_base`, the slot key `hostKey`, snapshot
  readers' legacy-key fallbacks) — do not "fix" those strings.
- **Rules / hardware layout / touch layout** (ADR 0003): the **rules** are the `.kmn` logic
  (Keyman Developer's "Layout" tab maps here), the **hardware layout** is what each hardware
  key produces in each modifier state, and the **touch layout** is the
  `.keyman-touch-layout`. "Desktop", "tablet" and "phone" name form factors only — never say
  "desktop layout" for the hardware layout. Code identifiers and persisted values keep their
  `physical*` spelling (`"physical"`, `"physical-layout"`, `"physical-suggested"`) as wire
  names; do not rename them to `hardware*`.
- Don't cite specific GitHub issue numbers inside shipped code or comments — cross-link via
  commit messages and PR bodies (spec §18).
- **Studio-only conventions** (accessibility, spec 056; i18n message ids, spec 046) live in
  [packages/studio/CLAUDE.md](packages/studio/CLAUDE.md), which loads when working under
  `packages/studio/`.

## Commit and issue title style

Adopted from [keymanapp/keyman](https://github.com/keymanapp/keyman/issues). Format:
`<prefix>(<area>): <description>`.

**Prefixes**

- `bug` — issue titles only; a reported defect
- `fix` — PRs / commits that close a `bug`
- `feat` — new functionality (issues, PRs, commits)
- `docs` — documentation only
- `chore` — housekeeping with no behaviour change (deps bumps, formatting, build wiring)
- `maint` — internal cleanup that touches functional code but is not a feature or fix (renames,
  dead-code removal, shape-preserving cleanup)
- `refactor` — structural restructuring with no behaviour change
- `epic` — umbrella tracking issue (no area)
- `auto` — machine-generated (dep bumps, version bumps)

**Areas** (parenthesised after the prefix; pick the smallest that locates the change):
`contracts`, `tools`, `scaffolder`, `engine`, `studio`, `output`, `criteria`, `spec`, `process`,
`base-browser`, `deps`, `deps-dev`. Drop the area if the change spans more than one.

**Examples**

- `bug(scaffolder): scaffold() doesn't validate keyboardId per §10 Layer A check #1`
- `fix(scaffolder): validate keyboardId in scaffold() before VirtualFS write`
- `feat(tools): K_SYMBOLS placement algorithm + dry-run preview`
- `docs(spec): clarify §7.2 decision-tree firing order`
- `chore(deps): bump vitest 1.6 → 2.0`
- `maint(contracts): rename PatternQuestion.required → optional`

Keep `bug` and `fix` separate — `bug(...)` issues link to `fix(...)` PRs via `closes #N`. Mixing
the two blurs the issue/PR relationship.

## Agent skills

### Issue tracker

GitHub Issues on keyboard-studio/keyboard-studio via `gh`; external PRs are not a triage surface
(`/km-triage` owns PR review). See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Canonical role names, except needs-info is `question`. See
[docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single-context, but no `CONTEXT.md`: the glossary is
[docs/design-notes/keyboard-vocabulary-glossary.md](docs/design-notes/keyboard-vocabulary-glossary.md)
and ADRs are read through the [docs/adr/README.md](docs/adr/README.md) index. See
[docs/agents/domain.md](docs/agents/domain.md).
