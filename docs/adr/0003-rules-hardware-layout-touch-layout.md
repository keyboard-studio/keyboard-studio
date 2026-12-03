---
status: accepted
date: 2026-12-01
---

# A keyboard has rules, a hardware layout, and a touch layout — "desktop layout" is retired

> **This decision changes a settled glossary term.** The keyboard vocabulary glossary
> named your keyboard's non-touch key map the **desktop layout** and retired "hardware
> layout" as a base-keyboard synonym. This ADR records why the studio now says
> **hardware layout**, and why it names the `.kmn` logic **rules** rather than adopting
> Keyman Developer's "Layout".

## Context

Keyman Developer's **Layout** tab has always meant the `.kmn` file. It was named before
touch existed, when the `.kmn` was the whole keyboard. Its visual editor serves to lay out
the basic keys; once the author adds a custom rule or a deadkey, the tab can only show the
code, and there is no way back to the visual view. When touch arrived it got its own
**Touch Layout** tab, with a visual editor that keeps working, and the original tab was
never renamed. So in Developer, "Layout" and "Touch Layout" are not a pair: one is the
rules file under a historical name, the other is a key arrangement. Special rules are
Keyman's whole point, so for the keyboards that matter Developer has no key-level view of
the hardware keys at all.

The studio already models that view. The physical-layout decision
([physicalLayoutValue.ts](../../packages/studio/src/survey/assignLoop/physicalLayoutValue.ts))
records per-key mechanism assignments for the physical modality, separately from the
`.kmn` rules held in the `KeyboardIR`. But three sources named it three ways: the code
said *physical*, the UI copy said *desktop layout*, and the glossary said *desktop layout*
while retiring both "physical layout" and "hardware layout".

"Desktop" is the wrong axis. Keyman's `platform()` separates *input method* from *form
factor*: `touch` and `hardware` test whether the active device is touchable
([platformSystemStore.ts](../../packages/engine/src/simulator/vendor/keyman/engine/js-processor/platformSystemStore.ts#L30)),
while `desktop`, `tablet` and `phone` are form factors. A phone with a Bluetooth keyboard
behaves like a desktop: its keystrokes are hardware input and run the hardware rules.
"Desktop" is also already taken inside a touch layout, as one of its three platforms.

## Decision

**The studio names three things, and keeps them apart:**

- **Rules** — the `.kmn` logic (groups, stores, context, deadkeys, `platform()` guards).
  Every keystroke, from a hardware key or a touch key, resolves through the rules.
  Keyman Developer's Layout tab maps to *rules*, not to a layout.
- **Hardware layout** — what each hardware key produces in each modifier state, for
  hardware input on any form factor. It stays a key map when the keyboard has rules; a
  key whose output depends on context or a deadkey is shown as driven by the rules.
- **Touch layout** — the `.keyman-touch-layout`: geometry and key ids, whose behaviour
  resolves through the rules.

"Desktop", "tablet" and "phone" name form factors only. "Desktop layout" is retired as a
user-facing term. Code identifiers and persisted values keep their `physical*` spelling
(`"physical"`, `"physical-layout"`, `"physical-suggested"`) as wire names.

## Considered options

- **Adopt Developer's "Layout" for the `.kmn`.** Rejected: to an author "layout" reads as
  a key arrangement, and in Developer it means the rules file only by history. It would
  also leave the studio's key-level hardware view without a name.
- **"Physical layout."** Rejected: to keyboard people it already means the ANSI/ISO/JIS
  key shape and count (the ISO 102nd key), and the glossary's base-keyboard entry speaks
  of the physical keyboard the machine shipped with — the collision the glossary was
  written to remove.
- **Keep "desktop layout."** Rejected: it names a form factor, so it is wrong for a phone
  with a Bluetooth keyboard and ambiguous beside a touch layout's `desktop` platform.
- **Rename the code identifiers to `hardware*` as well.** Rejected: `"physical"`,
  `"physical-layout"` and `"physical-suggested"` are persisted, and the glossary already
  treats code-only spellings (`working copy`, `base-keyboard`) as acceptable when they
  are documented.

## Consequences

- The [keyboard vocabulary glossary](../design-notes/keyboard-vocabulary-glossary.md)
  replaces "Layouts of your keyboard" with "Rules and layouts" and updates its retirement
  table; the [touch editor glossary](../design-notes/touch-editor-glossary.md) defers to it.
- Shipped UI copy still says "desktop layout" until a copy sweep replaces it. Under spec
  046 that is rewording to the same meaning, so message ids are kept.
- `"desktop"` in code is mostly a genuine form factor or touch platform; any instance that
  means the hardware layout is sorted case by case, not renamed in bulk. Vendored Keyman
  code (`usesDesktopLayoutOnDevice`) is upstream and untouched.
- New specs and plans use *rules*, *hardware layout* and *touch layout*, and say
  *hardware* vs *touch* for input method.
