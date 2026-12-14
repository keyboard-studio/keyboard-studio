---
status: accepted
date: 2026-12-02
---

# The `.kvks` has one producer: a merge of the existing file, the keys the rules decide, and the author's saved review choices

> **Relates to ADR 0003.** ADR 0003 separates the rules, the hardware layout and the touch layout.
> The `.kvks` is the on-screen keyboard (OSK) of the hardware layout. It is not handled by the
> same module as the touch layout.

## Context

The `.kvks` pictures the hardware layout, so its keys are fixed to physical keys (vkey plus shift
state). The touch layout is fluid and has its own addressing. Today the `.kvks` has several
writers: a generator from the rules (`generateKvksFromIR`), the OSK editor, and regex patchers
that edit the shipped file's text (`applyKeycapLabelsToVfs`, the `.kvks` half of
`applyCarveKeycapRemovalsToVfs`, and the patchers in `packages/studio/src/lib/openApply/kvks.ts`).
The patchers bypass the existing kvks codec, so the OSK drifts from the rules.

The generator cannot simply replace the file. Run over the 858 keyboards in keymanapp/keyboards:

- It matches the shipped OSK exactly for 36 keyboards (4.2%).
- It omits 48,182 shipped keys, because it emits only the keys the rules touch.
- It loses the font in 852 keyboards, differs in header flags in 661, and drops bitmaps in 16.
- Its labels are wrong in known ways: deadkeys read "Deadkey61", combining marks lack U+25CC,
  context and index leak into labels, CAPS maps to Shift, and RALT maps to "A" instead of "RA".

The codec is not yet safe to merge through: `emit(parse(x))` is byte-identical for 0 of 858
keyboards (CRLF against LF, lost font size, BOM, bitmaps read as text, a spurious `chars`
attribute).

## Decision

OWNER RULING 2026-12-02 (Matthew Lee), after a KM crew review. One output-projection step produces the `.kvks`, from three parts:

- **Base:** the existing file. In Track 1 that is the copied keyboard's `.kvks`; in Track 2 it is
  the current released `.kvks`.
- **Regenerated:** the cells the rules decide, i.e. key labels derived from the `.kmn`.
- **Overlay:** the author's review choices, persisted per (shift, vkey), so a later change to the
  rules does not discard them.

Preview, `.kmp`, `.zip` and PR all read that step's output.

Everything the rules don't decide is preserved: header flags (`key102`, `displayunderlying`, and
`usealtgr` unless it is derived from RALT use), font name and size, bitmaps, per-key font and
colour, special and frame keys, keys the rules don't touch, and hand-set labels (on deadkeys, on
combining marks with a dotted circle, on multi-character outputs, in another script, and keys
deliberately left blank).

The author reviews before anything changes:

- a per-key before/after on a rendered keyboard;
- flags for labels that differ from the author's, keys dropped and keys added;
- "keep old label" per key, and "keep all hand-set labels";
- explicit confirmation.

In Track 2 nothing is written until the author accepts (Constitution Art III write-on-apply;
spec 111 FR-041..FR-050).

## Considered options

- **(a) Keep regex patching of the shipped file.** Rejected: the patches bypass the kvks codec,
  and the OSK drifts from the rules.
- **(b) Regenerate the whole file from the rules.** Rejected on the corpus evidence above: it
  drops shipped keys, fonts, flags and bitmaps, and its labels are wrong for deadkeys and
  combining marks.
- **(c) The merge above.** Accepted, unanimously, by km-keyman, km-domain, km-author and
  km-output. It matches Keyman Developer's own "Fill from layout", which fills in keys and
  leaves existing ones alone.

## Consequences

Four preconditions, in this order:

1. **Codec fidelity.** `emit(parse(x))` must be byte-identical across the corpus. `KvksIR` gains
   the fields it lacks.
2. **Generator fixes and hardware-layout fill.** Fill the keys the rules don't touch from the
   hardware layout. Fix deadkey labels, combining marks, context/index output, CAPS, RALT to
   "RA", and derived `usealtgr`. Add a native-speaker test per script.
3. **The review UI.**
4. **Retire the regex patchers**, only once the merge covers their cases.

Known gap, resolved by this single producer: in Track 1 the OSK step's `osk-layout` decision is
recorded but not projected into the `.kvks` (spec 111 lists it as out of scope for Open).

Until step 4, the patchers remain the shipped behaviour; this ADR is the target, not a claim
about current code.

## Status note (2026-12-14)

Precondition 1 is done: the codec round-trips every shipped `.kvks` byte for byte
(`kvks-fidelity.test.ts`, empty exception list) with edit locality pinned alongside it.
The assignment slice of step 4 is done: physical mechanism assignments now project their
decided cells through this merge (`pattern-apply/kvksProjection.ts`, wired at
`projectWorkingCopyVfs` step 3.5), so preview, `.kmp`, `.zip` and PR read the same
projected file. Still outstanding: precondition 2 (generator fixes + hardware-layout
fill), precondition 3 (the review UI and its persisted per-key choices), and the
remaining patchers (carve keycap removals, the open-apply OSK path).
