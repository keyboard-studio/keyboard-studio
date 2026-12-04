# Feature Specification: OSK editor step

**Feature Branch**: `km/osk-editor`

**Created**: 2026-11-03

**Status**: Shipped (as-built)

**Owner**: Studio team

## Purpose

After the Mechanical gallery assigns physical keys, the author customizes the
desktop on-screen keyboard (OSK): key labels, deadkey labels, and display
options. The step emits a `.kvks` XML via the `KvksIR` → XML seam.

## Placement

The `osk` step sits on the manifest spine between `mechanisms` and `touch`.
Advance: `mechanisms` → `osk` → (`touch_seed_source` fork) → `touch`.
The gallery decision module is `oskLayout` (`provides: ["osk-layout"]`,
`requires: ["physical-layout"]`, `screen: "osk"`); recording is step-side via
`completeOskStep` on Continue.

## Decisions (Matthew, 2026-11-03)

- Labels are free text and may differ from output (for understanding).
- Empty label + output is an editor error.
- Deadkey labels are human-readable, never raw `dk(...)`.
- `display-underlying-chars` and 102nd-key toggles are in.
- Dotted-circle diacritic base is a separate issue.
- Bitmaps/exports are out of scope.

## Scope

- Phase 1 engine: `emitKvks` (`KvksIR` → XML), `generateKvksFromIR` (base OSK),
  `KvksIR` `key102` / `displayUnderlying` flags.
- Phase 2: `OskEditor` React canvas wired as the `osk` step after the
  Mechanical gallery.
- Out of scope: bitmap export, dotted-circle diacritic base handling.

## Amendment 2026-12-02: one producer for the `.kvks`

OWNER RULING 2026-12-02, recorded in [ADR 0005](../../docs/adr/0005-kvks-single-producer.md). The
`.kvks` is produced by one output-projection step that merges the existing file, the keys the
rules decide, and the author's saved per-key review choices (per shift and vkey). Preview,
`.kmp`, `.zip` and PR read that output.

- **Superseded:** Scope's `generateKvksFromIR` as the "base OSK". It no longer yields the whole
  file; it supplies only the regenerated cells. Whole-file regeneration is rejected.
- **Superseded:** "Bitmaps/exports are out of scope" (Decisions) and the Out-of-scope bitmap line,
  as to bitmaps in an existing file: they are now preserved, with font, header flags, per-key
  font and colour, and special keys. Bitmap *authoring* stays out of scope.
- **Narrowed:** "Labels are free text" stands. A hand-set label (deadkey, combining mark with a
  dotted circle, multi-character output, another script, or blank) is kept across rule changes.
- **Added:** a per-key before/after review, flags for changed, dropped and added keys, "keep old
  label" per key and "keep all hand-set labels", and explicit confirmation.
- **Sequence:** codec fidelity first, then generator fixes, then the review UI, then retiring the
  regex patchers (see the ADR's Consequences). Until then the shipped behaviour is unchanged.
- **Known gap:** in Track 1 the step's `osk-layout` decision may not reach the `.kvks`; the single
  producer resolves it.
