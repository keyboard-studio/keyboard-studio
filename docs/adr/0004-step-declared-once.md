---
status: accepted
date: 2026-12-01
---

# A step's id and flags are declared once; every other step list is derived or checked against it

> **Extends ADR 0001.** ADR 0001 made the Flow Map a projection of the step definitions the
> runtime executes. This ADR applies the same rule to the studio's other lists of steps.

## Context

ADR 0001 kept the Flow Map off any hand-kept list of steps. The rest of the studio did not
follow. Before this ADR, a step id was written into four unions: `ActiveStepId` twice (in
`steps/advance.ts` and `stores/surveySessionStore.ts`), `StepId` in `steps/phases.ts`, and a
fourth in a test. Each union's comment said a layer rule forced the copy. Whether a step was
full-screen was declared on the step (`layout: "full"`) and again in a `FULL_LAYOUT_IDS`
allowlist in `steps/manifest.ts`, plus its copy in the manifest test. A step's `lock` flag
was added in the manifest's pool, away from the step's declaration.

The costs were measurable. The css, html, icon and osk steps each needed a follow-up "wire it
in" commit because a copy was missed. The allowlist's one-line error message, which named
every full-screen step, caused a merge conflict that had to be fixed by hand. Two copies had
already drifted: the resume banner's step labels lacked `trial` and `publish`, and the test
union lacked seven ids. The allowlist began in spec 028 as a temporary guard "until Stage 5".
After Stage 5, `step.layout` itself decided the layout, and the list no longer added anything.

## Decision

A step's id and its flags (`layout`, `lock`, `surface`) are declared once, on the step.

- **Step ids** come from one leaf module, `steps/stepIds.ts` (`STEP_IDS`, `StepId`,
  `ActiveStepId`), which imports nothing so that every layer may import it. A check in
  `validateManifestShape` fails when `STEP_IDS` lists a different set of ids from the ones
  the manifest derives. The list exists only because a TypeScript literal union can't be
  computed from steps that are derived at runtime. The check covers membership only: order
  stays derived from the gallery modules (ADR 0001), so reordering steps never edits
  `STEP_IDS`.
- **Flags** are set where the step is declared, in `registerEditorSteps.ts`. Each full-screen
  step gives its reason in a comment beside `layout: "full"`. There is no allowlist.
- **Tables keyed by step** (labels, headless drivers) are typed `Record<StepId, …>` or
  `Partial<Record<StepId, …>>`. A full `Record` is used wherever a missing step is a defect.

These remain deliberate second copies:

- `PHASES` membership: the product owner sets which phase a step belongs to.
- The `stepOrder.parity.test.ts` baselines: a frozen independent record; changing them is a
  decision, never a regeneration.
- `decisions/legacyStepIds.ts`: a frozen historical inventory.

## Considered options

- **Derive `StepId` from the step pool's type** (`typeof stepPool[number]["id"]`). Rejected:
  `stores/` would have to import the pool, and the pool imports the step hosts. That
  recreates the import cycles that `steps/derivedViews.ts` was split out to break.
- **Discover steps with `import.meta.glob`.** Rejected: it works only under Vite, Node tooling
  can't use it, dependency-cruiser can't see the imports, and it runs into the step registry's
  documented initialization-order cycle.
- **Keep the copies and add more guardrail tests.** Rejected for the reason ADR 0001 rejected
  it: "cannot drift silently" is weaker than "cannot drift by construction".
- **A generic manifest-driven runner** (no per-step `case` in `advance.ts`). Out of scope: ADR
  0001 rejected it for now, and this ADR does not reopen that.

## Consequences

- Adding a step means adding its id to `STEP_IDS` and declaring the step. The load-time check
  and the compiler catch every place that is now missing it.
- A new list keyed by step id is typed from `StepId`. It is never a fresh string union.
- A full-screen step explains itself on its own declaration. Review checks that reason; no
  shared list does.
