# Docs Manifest

Owned by `/km-doc`. Update this file whenever a doc is added, archived, or re-scoped.

## Release docs

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| `CHANGELOG.md` (repo root) | Versioned user-visible changes | Every public-API commit | planned — not yet created; `/km-doc` starts it under `[Unreleased]` at the first public-API commit |

## Architecture / module docs

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`packages/engine/README.md`](../packages/engine/README.md) | Engine package surface: validator, compiler, simulator, loader, output, codec | New engine module, public-API addition or removal | live |
| [`packages/contracts/README.md`](../packages/contracts/README.md) | Contracts package: all shared TS types, revision policy | New type file added or removed from `packages/contracts/src/` | live |
| [`packages/studio/README.md`](../packages/studio/README.md) | Studio SPA shell overview | SPA architecture changes | live |
| [`docs/github-integration.md`](github-integration.md) | GitHub integration architecture: auth flow, delivery paths (A/B/C why), OAuth-backend contract | Delivery-path or OAuth architecture changes | live |

## Convention docs

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/criteria.md`](criteria.md) | Criteria catalog and band classification guidance | Criteria band changes; new criteria categories | live |
| [`docs/lint.md`](lint.md) | Linter check reference | New Layer-A/B/C checks; check reclassification | live |
| [`docs/keyboard-design-principles.md`](keyboard-design-principles.md) | Keyboard design guidance | New design decisions ratified in spec | live |
| [`docs/discus-principles-integration.md`](discus-principles-integration.md) | DISCUS principles integration notes | Changes to criteria.json DISCUS rows | live |
| [`content/facets/**`](../content/facets/) + [`utilities/facet-lint/index.js`](../utilities/facet-lint/index.js) | Facet catalog (23 records) and its plain-node structural checker | New/changed facet record; facet-lint rule changes | live |
| [`docs/accessibility.md`](accessibility.md) | ADA/WCAG 2.2 AA approach: measurement contract, UI house rules, curated resources | House-rule changes; new a11y tooling; spec 056 cycle closes | live |
| [`docs/advance-labels.md`](advance-labels.md) | Advance-button label rule (#1900): mid-journey steps say "Continue"; "Finish"/"Done" reserved for the journey-end step; enforced by `advanceLabels.test.ts` | Label-rule changes; journey-end allowlist changes | live |
| [`docs/working-agreement.md`](working-agreement.md) | Team working agreement | Team process changes | live |
| [`CODING_STANDARDS.md`](../CODING_STANDARDS.md) + [`utilities/standards-lint/index.js`](../utilities/standards-lint/index.js) | Every coding standard with the check that enforces it; judgement calls in prose. The lint keeps citations and checks in step | New or renamed lint rule / depcruise rule / `pnpm lint` step; a reviewer catching the same mistake twice | live |
| [`docs/adr/README.md`](adr/README.md) | ADR index (read by the plan template's Decisions & Vocabulary Check), glossaries, when to write an ADR | Any ADR added or superseded | live |
| [`docs/github_flow.md`](github_flow.md) | Delivery-option progress (Options A/B/C) | Scaffolder, VFS, or output-path work lands | live |

## Usage / workflow docs

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/archive/making-a-template.md`](archive/making-a-template.md) | Template authoring guide | Template pipeline changes | archived |
| [`docs/keyboard-documentation-plan.md`](keyboard-documentation-plan.md) | Generic plan/checklist for writing an authored keyboard's docs (README, HISTORY, LICENSE, welcome/readme.htm, help.php) | Doc-generation stubs change; criteria.md doc-section changes | live |
| [`docs/archive/Checking Keyman Keyboard Pull Requests.md`](<archive/Checking Keyman Keyboard Pull Requests.md>) | PR review checklist | Criteria or review-process changes | archived |
| [`docs/triage-scheduling.md`](triage-scheduling.md) | Issue triage and scheduling guide | Process changes | live |
| [`docs/nanolize-status.md`](nanolize-status.md) | Nanolize run tracker: one row per package run, checks, branch/PR, state | Each nanolize run delivers or changes review state | live |
| [`docs/workflow-model.md`](workflow-model.md) | Hybrid authoring flow (Track 1 + Track 2), working-copy spine, node vocabulary, question inventory, efficiency findings, decisions; spec §8 is authoritative | Spec §8 workflow changes; two-track authoring changes | live |

## Audit / inventory docs

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/spec-signoff.md`](spec-signoff.md) | Spec review-cycle log and decision summary (D1-D9) | New spec version sign-off | live |
| [`docs/archive/survey-gap-analysis.md`](archive/survey-gap-analysis.md) | Survey gap analysis | Survey changes | archived |
| [`docs/placement-intelligence-review.md`](placement-intelligence-review.md) | Placement intelligence review findings | Placement algorithm changes | live |
| [`docs/keyboard-index.md`](keyboard-index.md) | Keyboard phonebook (BCP47, author, path per keyboard referenced) | Any keyboard cited or introduced in the repo | live |
| [`docs/archive/review-loop/STATUS.md`](archive/review-loop/STATUS.md) | Automated review-loop iteration queue | New review-loop iterations | archived |

## Design notes (investigation / proposal records)

Investigation write-ups and rework proposals — not spec changes themselves;
promote to a `/speckit-specify` feature or a spec amendment before anything
here is treated as ratified. Surfaced here because these three existed on
disk but were not previously tracked in this manifest (a gap found while
registering the fourth).

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/design-notes/question-unification-findings.md`](design-notes/question-unification-findings.md) | Root-cause trace + reachability matrix for the question-unification migration | Superseded once the migration plan fully lands | live |
| [`docs/design-notes/question-unification-migration-plan.md`](design-notes/question-unification-migration-plan.md) | Migration plan for the question-unification rework | Migration phase changes | live |
| [`docs/design-notes/mechanism-gallery-flow.md`](design-notes/mechanism-gallery-flow.md) | Mechanism gallery flow investigation | Mechanism gallery rework | live |
| [`docs/design-notes/survey-flow-rework.md`](design-notes/survey-flow-rework.md) | Proposed 8-act rework of the studio survey flow (Discovery/Inventory/Approve-strategies split); `pb_*` → act ledger, strategy-card inputs/writes ledger, facet-catalog gaps | Survey manifest spine changes; phase_b_characters flow reorders (membership in `packages/studio/src/survey/questions/registry.ts`; the `.modular.yaml` file was retired per spec 087); `orth.inventory-delta` wiring | live |

## Corpus-derived artifacts

Machine-generated, committed indexes derived from the sibling `keymanapp/keyboards` corpus at build time.
Regenerate (do not hand-edit) via each artifact's tool.

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/keyboard-facet-index.json`](keyboard-facet-index.json) | Per-keyboard facet index (spec 070): script facet + provenance/freshness per corpus keyboard. Built by [`utilities/facet-index`](../utilities/facet-index/); validated by [`utilities/facet-index-lint`](../utilities/facet-index-lint/index.js) in `pnpm lint` | Corpus rescan; new facet definition; UCD/scanner version bump | live |
| [`docs/keyboard-facet-index.md`](keyboard-facet-index.md) | Human-readable audit companion to the facet index (build inputs, per-facet coverage, sample rows) | Regenerated with the JSON on every `facet-index` build | live |
| [`docs/import-corpus.json`](import-corpus.json) | Import-fidelity corpus fixtures/results | Import-fidelity (Layer A') corpus changes | live |
| `placement-priors.json` | **Moved** (issue #1004) to [`packages/engine/data/placement-priors.json`](../packages/engine/data/placement-priors.json) — runtime data consumed by the studio belongs inside the owning package (engine), parsed through a zod schema at the boundary, not homed in `docs/`. Regenerated by [`utilities/supportability-scanner`](../utilities/supportability-scanner/) `--emit-placements` (default `--placement-out`: `packages/engine/data`). | Corpus signal changes; placement algorithm changes | moved |

## Spec amendments

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`docs/archive/spec-amendment-2026-06-08-keyboardir.md`](archive/spec-amendment-2026-06-08-keyboardir.md) | v1.1.0 KeyboardIR import amendment record | Superseded by spec.md §19 | archived |
| [`docs/archive/spec-amendment-2026-06-11-placement-priors.md`](archive/spec-amendment-2026-06-11-placement-priors.md) | v1.1.1 placement-priors amendment record | Superseded by spec.md §19 | archived |

## Project guidance

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| [`CLAUDE.md`](../CLAUDE.md) | Agent and contributor guidance; architecture map; build commands | Architecture changes; new packages; process updates | live |
| [`README.md`](../README.md) | One-line external project description | Significant scope changes only | live |

## Templates

| Doc | Purpose | Update Triggers | Status |
|---|---|---|---|
| _(none yet)_ | `docs/_templates/` directory not yet created | When a third recurrence of a structure pattern appears | — |

---

**Last verified:** 2026-07-20
**Manifest owner:** `/km-doc`
