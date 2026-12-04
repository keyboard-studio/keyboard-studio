# Architecture decision records

An ADR records a ruling that binds more than one feature: why the code is shaped the way it is,
so the next spec doesn't undo it by accident. Under the constitution's precedence table a
recorded ruling beats spec text, and a ruling that binds beyond one feature is recorded here
(Precedence: product rulings). Every `/speckit-plan` checks
itself against this index (the Decisions & Vocabulary Check in
[plan-template.md](../../.specify/templates/plan-template.md)).

**Read this index, not every ADR.** Open an ADR only when its one-line summary touches your
change.

## Index

| ADR | Status | Rules that |
|---|---|---|
| [0001](0001-flow-map-derived-from-one-source.md) | accepted | The Flow Map is projected from the same step definitions the runtime executes; no parallel list of steps or flows feeds the map. |
| [0002](0002-touch-grid-renders-the-last-key-stretched.md) | accepted | The touch key grid absorbs row slack into the last key, as KeymanWeb does, instead of drawing it as a hatch (reverses spec 063 FR-039). |
| [0003](0003-rules-hardware-layout-touch-layout.md) | accepted | A keyboard has rules (the `.kmn`, Keyman Developer's "Layout" tab), a hardware layout, and a touch layout; "desktop layout" is retired, and "desktop" names a form factor only. |
| [0004](0004-step-declared-once.md) | accepted | A step's id and flags are declared once, on the step; every other step list is derived from that declaration or checked against it (extends 0001). |
| [0005](0005-kvks-single-producer.md) | accepted | The `.kvks` has one producer, a merge of the existing file, the keys the rules decide, and the author's saved per-key review choices; whole-file regeneration and regex patching of the shipped file are rejected. |

Add a row in the same PR that adds an ADR. When an ADR is superseded, change its status here
to `superseded by NNNN`; don't delete the row.

## Earlier decisions

Decisions D1–D14 ([spec.md](../../spec.md) §14, history in
[spec-signoff.md](../spec-signoff.md)) predate this folder. Where they still bind, the constitution's Articles or the
architecture invariants in [CLAUDE.md](../../CLAUDE.md) restate them (for example D3, the single
300 ms validation cycle). Reopening one follows the constitution's Governance section. Don't copy
them here unless one is being superseded.

## Glossaries

ADRs and plans use these terms; a new or changed term lands in the glossary in the same PR.

- [keyboard-vocabulary-glossary.md](../design-notes/keyboard-vocabulary-glossary.md) — Keyman's
  keyboard terms (base keyboard, copied keyboard, starting point; rules, hardware layout,
  touch layout) and the matching code identifier families.
- [touch-editor-glossary.md](../design-notes/touch-editor-glossary.md) — the key-level touch
  editor's terms.

## When to write one

Write an ADR when all three hold:

1. **It binds beyond one feature.** A later spec could reasonably do the opposite without
   knowing.
2. **It's hard to reverse** once code depends on it.
3. **There was a real trade-off**: a sensible alternative was rejected for a reason worth
   keeping.

A ruling that fails the first test belongs in its own spec's clarifications. Typical triggers: a
`/speckit-clarify` answer that sets policy for a whole area, a lead ruling recorded in an issue,
or a review finding that reverses a shipped spec.

## Format

File name `NNNN-short-slug.md`, the next free number. Front matter `status` (`proposed`,
`accepted`, `superseded by NNNN`) and `date`. Then a title that states the decision as a
sentence, and Context, Decision, Consequences sections. A paragraph each is often enough.
0001 and 0002 are worked examples.

A superseding ADR names the ADR it replaces in its first paragraph, and the replaced ADR's
status changes in the same PR. Editing an accepted ADR's decision in place is not allowed.
