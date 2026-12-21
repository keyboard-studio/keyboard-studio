// Layout-tab edit operations (spec 117, contracts/layout-ops.md). One confirmed edit is one
// `LayoutOperation`, an entry of the `kmn-edits` decision (./kmnEdits) that the engine's
// `replayKmnEdits` replays. Additive; the locked `Pattern` schema is untouched.

/** A Keyman modifier token inside a vkey bracket (`[SHIFT K_A]`). */
export type ModifierToken =
  | "SHIFT"
  | "CAPS"
  | "NCAPS"
  | "ALT"
  | "RALT"
  | "LALT"
  | "CTRL"
  | "RCTRL"
  | "LCTRL";

/** A desktop layer, e.g. `[]`, `["SHIFT"]`, `["SHIFT", "RALT"]`. */
export type LayerCombo = readonly ModifierToken[];

/**
 * `deadkeyId` is the inner token of the emitted `dk(...)` (research R2, T003): a numeric id as
 * four-digit lowercase hex ("0001"), or a name verbatim ("acute"), which is never all-hex. Compare
 * numeric ids by `parseInt(s, 16)` and names by `deadkeyNameKey`.
 */
export type LayoutOutput =
  | { kind: "text"; text: string }
  | { kind: "deadkey"; deadkeyId: string }
  | { kind: "nul" };

export type LayoutContextElement =
  | { kind: "text"; text: string }
  | { kind: "deadkey"; deadkeyId: string };

/** What came before a contextual row's keystroke. */
export type LayoutContext = readonly LayoutContextElement[];

/** What context + keystroke become. */
export type LayoutBecomes = readonly LayoutContextElement[] | { kind: "nul" };

/** `seq` is monotonic per draft; `at` is a timestamp in ms. */
export type LayoutOperation = { seq: number; at: number } & (
  | { op: "set-key"; vkey: string; layer: LayerCombo; output: LayoutOutput }
  /** Replay drops the earlier `set-key`s of this slot. */
  | { op: "clear-key"; vkey: string; layer: LayerCombo }
  | { op: "set-row"; vkey: string; layer: LayerCombo; context: LayoutContext; becomes: LayoutBecomes }
  | { op: "remove-row"; vkey: string; layer: LayerCombo; context: LayoutContext }
  /** No IR effect: keeps the case-partner proposal from being offered again. */
  | { op: "decline-case-partner"; vkey: string; layer: LayerCombo; partner: string }
);
