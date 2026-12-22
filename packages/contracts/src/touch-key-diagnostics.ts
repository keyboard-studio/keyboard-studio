// touch-key-diagnostics — the `TouchKeyFinding` / `TouchKeyFix` shape and the detectors of the
// edit-time touch-key diagnostics (spec 063 T113; FR-040, FR-041, FR-044; data-model.md §10 of
// specs/063-touch-key-editor).
//
// Why contracts and not engine: FR-040's operative clause is that "edit-time diagnostics and
// their Layer C siblings MUST share one underlying implementation … so the two cannot drift
// apart". Layer C (`@keymanapp/keyboard-lint`) may not import engine (`lint-not-to-engine`) and
// contracts may not import any workspace package (`contracts-is-the-dependency-root`), so the
// shape and, from T114, the detectors live here, as `touch-key-rule-join.ts` does. Engine's
// `pattern-apply/touchKeyDiagnostics.ts` (T113) re-exports every symbol and keeps the one
// detector that reads the engine-owned `KeyEditOverlay`, `findMixedSuppressRemove`, so the studio's
// sanctioned entry point into engine is unchanged and no existing import site moves.
//
// No English prose crosses this boundary (FR-044 / FR-051): every `TouchKeyFinding.fields`
// value is structured data, and the studio composes and localizes the copy; a `message:` string
// in this file is a defect. Layer C's `LintFinding` does carry prose, being a terminal report:
// Layer C is a formatter over these detectors (T114), not a second detector.
//
// Codes: FR-040 names ten upstream/net-new checks. Nine are findings; the tenth, `0x05A`
// (`ERROR_TouchLayoutInvalidIdentifier`), is a validity concern that FR-040 routes to edit-time
// rejection (FR-045, T118) for author input and to Layer A′ import-fidelity
// (`layer-a-prime.ts`, T043) for imported content. Nothing here emits it.
//
// code | upstream | detector's original home
// TOUCH_KEY_NO_RULE | WARN_TouchLayoutCustomKeyNotDefined 0x092 | Layer C KM_LINT_TOUCH_KEY_NO_RULE (T034)
// TOUCH_KEY_MISSING_LAYER | WARN_TouchLayoutMissingLayer 0x091 | Layer C KM_WARN_TOUCH_MISSING_LAYER (T036)
// TOUCH_KEY_UNIDENTIFIED | WARN_TouchLayoutUnidentifiedKey 0x099 | net-new at T114
// TOUCH_KEY_MISSING_REQUIRED_KEYS | WARN_TouchLayoutMissingRequiredKeys 0x093 | Layer C KM_WARN_TOUCH_MISSING_REQUIRED_KEY (T039)
// TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL | WARN_TouchLayoutSpecialLabelOnNormalKey 0x0A9 | net-new at T114
// TOUCH_KEY_DUPLICATE_ID | none | Layer C KM_WARN_TOUCH_DUPLICATE_KEY_ID (T035)
// TOUCH_KEY_RULE_ORPHAN | none | Layer C KM_LINT_TOUCH_RULE_ORPHAN (T037)
// TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH | none (FR-029d) | engine touchKeyDiagnostics.ts (T102)
// TOUCH_KEY_HALF_DONE_SUPPRESSION | none (FR-029c) | engine touchKeyDiagnostics.ts (T101)
//
// Riders, not part of FR-040's nine (SC-007's count does not include them):
// - TOUCH_KEY_ID_CASE — the spec's Edge Cases require the latent case asymmetry be reported
//   ("Join case-insensitively; report the mismatch as a hint"); Layer C's
//   `KM_HINT_TOUCH_KEY_ID_CASE` (T038).
// - TOUCH_KEY_MIXED_SUPPRESS_REMOVE — FR-029h / US4 AS8, shipped in Phase 8 (T103); its
//   detector stays in engine because it reads the overlay, not a layout.
// - TOUCH_KEY_ROW_CROWDED — spec 065 FR-014, the edit-time face of Layer C's check 18.3. What
//   spec 065 adds is the edit-time report and one shared threshold table (`row-metrics.ts`).
//
// Severity: data-model.md §10 names three values and no detector emits "error", on purpose.
// Keyman Developer's touch-layout validator has exactly one error (0x05A), which FR-040 routes
// away from the finding path, and keyboard-lint ships no error-severity check: the join
// contract's §5 states "every code in the table stays warning-or-hint". The value stays in the
// union because the studio's rendering already handles it (`KeyInspector.tsx`'s `severityStyle`,
// `KeyGridCell.tsx`'s `worstSeverity`) and narrowing it would make that branch dead code for no
// gain; a future error needs that sign-off (a layering change nobody has signed off on), not a
// type change.

import type { KeyboardIR, TouchKeyIR, TouchLayoutIR } from "./keyboard-ir";
import {
  hasAnyBinding,
  isCustomTouchKeyId,
  isJoinableKeyId,
  normalizeTouchKeyId,
  type TouchKeyRuleIndex,
} from "./touch-key-rule-join";
import { resolveTouchProduction, touchKeyStateFromLayerId } from "./touchProduction";
import { collectReachableTouchKeyIds, collectTouchRuleOrphans } from "./ir/reachableProducedSet";
import { decodeUnicodeKeyId, isDeadkeyStyledKeyClass, isSpacerKeyClass } from "./touch-coverage";
import { createKeyOccurrenceCounter, touchKeyAddress } from "./touch-key-address";
import { computeRowMetrics } from "./row-metrics";
import { touchSubKeys } from "./touch-layer-walk";

/** `"error"` is in the union but unreachable from every detector today (see the header). */
export type TouchKeyFindingSeverity = "error" | "warning" | "hint";

/**
 * Every edit-time touch-key diagnostic code (see the header table for the upstream `kmcmplib`
 * warning each one mirrors).
 *
 * Adding a code is a real commitment: T115/T116 require at least one fix descriptor and a
 * localized copy entry for every member, and `findingCopy.ts` is exhaustive over this union (a
 * `never`-checked switch), so an addition that skips the copy fails the build rather than
 * rendering a raw code string.
 */
export type TouchKeyFindingCode =
  // The nine FR-040 findings.
  // 0x092: a custom (`T_`) key with no rule of any role.
  | "TOUCH_KEY_NO_RULE"
  // 0x091: a `nextlayer` naming a layer the platform does not declare.
  | "TOUCH_KEY_MISSING_LAYER"
  // 0x099: a key id the compiler cannot resolve — empty, or outside `K_`/`T_`/`U_`.
  | "TOUCH_KEY_UNIDENTIFIED"
  // 0x093: a layer missing one of upstream's `CRequiredKeys`.
  | "TOUCH_KEY_MISSING_REQUIRED_KEYS"
  // 0x0A9: a `*…*` frame label on a key that is not a frame key.
  | "TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL"
  // Two keys sharing an id within one layer: a rule keyed on it is ambiguous.
  | "TOUCH_KEY_DUPLICATE_ID"
  // A rule keyed on a touch key id nothing reachable carries.
  | "TOUCH_KEY_RULE_ORPHAN"
  // FR-029d: a layer-switch key whose `sp` disagrees with the active/inactive rule.
  | "TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH"
  // FR-029c: the compound suppress action applied to only one of its two halves.
  | "TOUCH_KEY_HALF_DONE_SUPPRESSION"
  // Riders, not part of FR-040's nine.
  // Edge Cases: layout and rule spell one id with different case. A hint; nothing is broken. Already
  // implemented as Layer C's `KM_HINT_TOUCH_KEY_ID_CASE` (T038), so surfacing it edit-time costs one
  // delegation and no new logic.
  | "TOUCH_KEY_ID_CASE"
  // FR-029h / US4 AS8: one layer's committed edits mix `suppress` and `remove`.
  | "TOUCH_KEY_MIXED_SUPPRESS_REMOVE"
  // Spec 065 FR-014: a row with more interactive keys than its platform's maximum. Its Layer C
  // sibling (`KM_WARN_TOUCH_KEYS_PER_ROW`, check 18.3) reads the same table (`row-metrics.ts`).
  // Non-blocking by construction: `warning` severity, and nothing in the edit path consults it
  // before committing. FR-014's operative clause is that exceeding the maximum "MUST NOT be
  // prevented": the author is told, and the edit succeeds.
  | "TOUCH_KEY_ROW_CROWDED"
  // Spec 065 FR-036: a keycap not recognisably related to what the key types. A hint, never
  // blocking, because a keycap that "does not match" is a judgement, not a defect: plenty of real
  // keyboards label a key with something deliberately unlike its output. Most often it is a label
  // left over from whatever the key produced before. The five gating conditions (FR-036, contract
  // §3.1) keep it quiet, and an author who set the keycap themselves (`keycapAuthored`) is never
  // asked.
  | "TOUCH_KEY_KEYCAP_MISMATCH";

/**
 * What `TouchKeyFinding.address` names. Absent means "key", the overwhelmingly common case.
 * "layer": no one existing key (a missing required key, a crowded row); "rule": a `.kmn` rule.
 *
 * - "layer": `TOUCH_KEY_MISSING_REQUIRED_KEYS` is about a key that is *absent*. Its address is the
 *   address that key WOULD have (so the fix knows exactly where to add it), well-formed and
 *   parseable but resolving against no cell in the grid.
 * - "rule": `TOUCH_KEY_RULE_ORPHAN`'s subject is a `.kmn` rule, and for the `absent` reason there
 *   is no platform or layer to name at all.
 *
 * The studio uses this to decide where a finding renders: "key" findings ride their cell, the
 * other two surface in the grid's layer-level strip (T117). Without the discriminator a
 * layer-scoped finding would look like a key finding whose cell had silently vanished.
 */
export type TouchKeyFindingScope = "key" | "layer" | "rule";

/**
 * Add a `.kmn` rule for a key that has none: US5 AS1's first offer for a dead `T_` key. A
 * descriptor, not the rule: synthesizing the rule text is `touchRuleSynthesis.ts`'s job (Phase 6),
 * and which character the rule should output is a question only the author can answer, so acting
 * on this fix opens the assign panel rather than committing a mutation.
 */
export interface AddRuleFix {
  readonly kind: "addRule";
  readonly address: string;
  readonly keyId: string;
}

/**
 * Rename a ruleless `T_*` key to a self-outputting `U_<HEX>` id: US5 AS1's second offer. `toId` is
 * present only when the current id already encodes a codepoint recoverable without asking the
 * author (e.g. `T_0301` becomes `U_0301`); otherwise the studio must prompt, as {@link AddRuleFix}
 * does.
 */
export interface ConvertToUnicodeIdFix {
  readonly kind: "convertToUnicodeId";
  readonly address: string;
  readonly keyId: string;
  readonly toId?: string;
}

/**
 * Rename a key. `toId` present means the detector found one unambiguous target (the rule's own
 * spelling for a case mismatch; the orphaned rule's key id for a near-miss); absent means the
 * author must choose, and the fix is still concrete in FR-041's sense: it names the key and the
 * reason.
 */
export interface RenameKeyFix {
  readonly kind: "renameKey";
  readonly address: string;
  readonly toId?: string;
}

/**
 * Repoint a dangling `nextlayer` at a layer that exists: US5 AS2's first offer. `candidates` is the
 * platform's declared layer ids, so the studio can offer a picker without re-walking the layout.
 */
export interface RepointNextlayerFix {
  readonly kind: "repointNextlayer";
  readonly address: string;
  readonly from: string;
  readonly candidates: readonly string[];
}

/** Remove the layer switch entirely: US5 AS2's second offer. */
export interface RemoveNextlayerFix {
  readonly kind: "removeNextlayer";
  readonly address: string;
}

/**
 * Add the required keys a layer is missing (0x093). Layer-scoped: `address` is where the FIRST
 * missing key would go; `keyIds` is all of them, because upstream's own check accumulates per layer
 * and adding one of three is not a fix.
 */
export interface AddRequiredKeysFix {
  readonly kind: "addRequiredKeys";
  readonly address: string;
  readonly platform: string;
  readonly layerId: string;
  readonly keyIds: readonly string[];
}

/**
 * Clear a `*…*` special label from a key that is not a frame key (0x0A9), so the keycap shows
 * literal text again. The sibling fix, {@link MarkAsFrameKeyFix}, takes the opposite reading of the
 * same defect.
 */
export interface ClearSpecialLabelFix {
  readonly kind: "clearSpecialLabel";
  readonly address: string;
  readonly text: string;
}

/**
 * Accept the `*…*` label as intended and make the key an actual frame key (`sp: 1`). Deliberately
 * separate from {@link SetLayerSwitchSpFix}, whose `sp: 1 | 2` encodes the layer-switch
 * active/inactive alternation and would lose that meaning if it doubled as a generic "set sp" fix.
 */
export interface MarkAsFrameKeyFix {
  readonly kind: "markAsFrameKey";
  readonly address: string;
}

/**
 * Complete a half-done suppression: sets BOTH `sp` and the id to the paired sentinel in one op,
 * exactly as `applySuppressSemantics` already enforces for a fresh suppression. Shared by both
 * `TOUCH_KEY_HALF_DONE_SUPPRESSION` branches: "still live" already has the correct `sp` and needs
 * the paired sentinel id; "invisible dead key" already has the correct sentinel id and needs the
 * paired `sp`. Either way the completing op is identical in shape.
 */
export interface CompleteSuppressionFix {
  readonly kind: "completeSuppression";
  readonly address: string;
  readonly spClass: 9 | 10;
  readonly sentinelId: string;
}

/** Set a layer-switch key's `sp` to the active/inactive value the detector computed. */
export interface SetLayerSwitchSpFix {
  readonly kind: "setSp";
  readonly address: string;
  readonly sp: 1 | 2;
}

// "Look at this key." The fix of last resort, where no single mutation is right: a mixed
// suppress/remove layer (FR-029f offers three legitimate outcomes with real trade-offs, and no
// detector gets to pick one on the author's behalf) or a duplicate id whose disambiguation depends
// on intent this layer cannot see. FR-041 asks only that a fix be concrete, not that it be a data
// mutation.
export interface ReviewKeyFix {
  readonly kind: "reviewKey";
  readonly address: string;
}

// Bring a crowded row back under its platform maximum (spec 065 FR-014). A descriptor, not a
// mutation: WHICH `overBy` keys to drop is a question only the author can answer (the reasoning of
// ReviewKeyFix), so acting on this opens the row for editing rather than deleting anything.
// `rowIndex` is carried because this fix's subject is a row, and a `touchKeyAddress` names only
// platform + layer + key.
export interface TrimRowFix {
  readonly kind: "trimRow";
  readonly address: string;
  readonly rowIndex: number;
  readonly overBy: number;
}

// Relabel a key with the proposed keycap (spec 065 FR-036, FR-037). Unlike TrimRowFix and
// ReviewKeyFix this IS a concrete mutation: `proposeKeycap` already computed the right label, so
// there is a single unambiguous answer to apply. Applying it does not set `keycapAuthored`: the
// author accepted a proposal rather than writing one.
export interface SetKeycapFix {
  readonly kind: "setKeycap";
  readonly address: string;
  readonly proposed: string;
}

/** One offered remedy. Every member carries `address` so the studio can act without re-deriving where it applies. */
export type TouchKeyFix =
  | SetKeycapFix
  | AddRuleFix
  | ConvertToUnicodeIdFix
  | RenameKeyFix
  | RepointNextlayerFix
  | RemoveNextlayerFix
  | AddRequiredKeysFix
  | ClearSpecialLabelFix
  | MarkAsFrameKeyFix
  | CompleteSuppressionFix
  | SetLayerSwitchSpFix
  | TrimRowFix
  | ReviewKeyFix;

// One diagnostic. `fields` is structured data only (FR-044/FR-051; see the header warning about
// English prose). `fixes` always has at least one entry (FR-041): no detector returns an empty
// array from a push site, and `findingCopy.ts` (T116) has a localized label for every fix kind.
export interface TouchKeyFinding {
  readonly code: TouchKeyFindingCode;
  readonly severity: TouchKeyFindingSeverity;
  /**
   * `touchKeyAddress(platform, layerId, keyId)` form. For a missing required key it is the
   * address that key would have; for scope "rule" it is the rule's own struck-key id, which by
   * definition matches no key. See {@link TouchKeyFindingScope}.
   */
  readonly address: string;
  /** Absent means "key". */
  readonly scope?: TouchKeyFindingScope;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly fixes: readonly TouchKeyFix[];
}

/**
 * `finding.scope ?? "key"`, stated once so no consumer has to remember the default. The
 * absent-means-"key" encoding (rather than a required field) keeps every Phase 8 finding literal
 * valid unchanged.
 */
export function touchKeyFindingScope(finding: TouchKeyFinding): TouchKeyFindingScope {
  return finding.scope ?? "key";
}

// The detectors (spec 063 T114). One implementation per code, called by BOTH surfaces: edit-time
// (`useValidatorFindings.ts` via engine's `touchKeyDiagnostics` re-export, rendered by the key grid
// and its inspector, T115-T117) and Layer C (`keyboard-lint`'s `check-18-*` modules, now thin
// PROSE FORMATTERS: a Layer C check composes the English `message`/`hint` from a finding's
// `fields`; it does not re-derive which keys are defective). Every detector is a pure join over
// already-parsed inputs: no I/O, no timer, no throw (FR-042 / Decision D3). Behaviour, including
// the exemptions, the per-code dedup granularity and the opaque-fragment severity downgrade, is
// carried over verbatim from the Phase 4 Layer C checks and the Phase 8 engine checks, because
// those are the implementations calibrated against the corpus (T041/T042) and a "tidier" rewrite
// here would silently re-calibrate them.

// Ruleless sentinel ids the studio and the corpus both use for a deliberately inert key; a sentinel
// is not a dead key, its whole purpose is to produce nothing (join contract §5.1). The canonical
// list: `keyboard-lint`'s `_shared.ts` re-exports it as `TOUCH_SENTINEL_IDS` and engine's
// `keyIdMinting.ts` as `RESERVED_SENTINEL_KEY_IDS`; before T114 those were two hand-maintained
// copies, kept apart only because Layer C cannot import engine.
export const TOUCH_SENTINEL_KEY_IDS = ["T_BLANK", "T_SPACER", "T_NUL"] as const;

/**
 * Id prefixes never expected to carry a rule: Keyman Developer's auto-mint (`T_NEW_`) and our
 * reserved neutralization prefixes, written by the carve cascade, the touch-deletion overlay, and
 * key removal: a key we deliberately emptied must not then be reported as a defect we introduced.
 *
 * Compared against an upper-cased id: this is the *exemption* vocabulary. Engine's
 * `keyIdMinting.ts` keeps a separate, deliberately case-SENSITIVE `RESERVED_KEY_ID_PREFIXES` for
 * the different job of *rejecting* author input, where matching `t_new_foo` would be wrong.
 */
export const TOUCH_RULELESS_ID_PREFIXES = [
  "T_NEW_",
  "T_REMOVED_",
  "T_CARVED_",
  "T_TOUCHDEL_",
] as const;

/** Case-insensitive. */
export function isRulelessByConvention(keyId: string): boolean {
  const id = keyId.toUpperCase();
  return isSentinelId(id) || TOUCH_RULELESS_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * True for a `*`-prefixed frame-key label (`*Shift*`, `*abc*`, ...): Keyman's convention for a key
 * whose caption is drawn from a built-in string table rather than being literal output, so the
 * label is never a producer and the key is never expected to carry a rule. Deliberately looser than
 * {@link SPECIAL_LABEL_PATTERN}: an *exemption* should over-match rather than risk reporting a
 * frame key as dead.
 */
export function isFrameKeyLabel(text: string | undefined): boolean {
  return text?.startsWith("*") === true;
}

/**
 * Keyman's special-label form, restated from `ActiveRow.SPECIAL_LABEL` in the vendored KeymanWeb
 * source (`engine/keyboard/keyboards/activeLayout.ts`), which contracts cannot import (it is
 * engine-local vendored code). Unanchored, exactly as upstream is: `*Shift*` and `*abc*` match, and
 * so does a label that merely *contains* one, which is what upstream's own renderer keys on when it
 * decides not to draw the text literally.
 */
export const SPECIAL_LABEL_PATTERN = /\*\w+\*/;

type TouchPlatform = TouchLayoutIR["platforms"][number];
type TouchLayer = TouchPlatform["layers"][number];
type TouchRow = TouchLayer["rows"][number];

/** Per-key context yielded by {@link walkTouchKeys}. */
export interface TouchKeyContext {
  platform: TouchPlatform;
  layer: TouchLayer;
  row: TouchRow;
  rowIndex: number;
  key: TouchKeyIR;
  keyIndex: number;
  /**
   * Which key with this id, counted row-major within the layer from 0
   * ({@link createKeyOccurrenceCounter}), the fourth argument {@link touchKeyAddress} wants.
   *
   * Every detector below passes this. Duplicate ids inside one layer are routine, not rare
   * (`T_BLANK` alone is spelled dozens of times in a single corpus layer), and a bare address for a
   * repeated id resolves to the FIRST key with that id anywhere in the layer. Most fixes MUTATE the
   * key at their address (`setSp`, `renameKey`, `repointNextlayer`, `completeSuppression`,
   * `clearSpecialLabel`, `markAsFrameKey`), so an address off by an occurrence does not merely
   * mis-navigate: it edits a key the author never selected.
   *
   * In {@link walkTouchKeysDeep} this stays the occurrence of the MAIN key, which is the key an
   * address anchors to ({@link mainKeyOf}); a sub-entry is addressed by its own
   * `sk`/`multitap`/`flick` id, not by an occurrence.
   */
  occurrence: number;
}

type DeepTouchKeyContext = TouchKeyContext & { path: readonly TouchKeyIR[] };

function walkLayerKeys(
  platform: TouchPlatform,
  layer: TouchLayer,
  cb: (ctx: TouchKeyContext) => void,
): void {
  const nextOccurrence = createKeyOccurrenceCounter();
  layer.rows.forEach((row, rowIndex) => {
    row.keys.forEach((key, keyIndex) => {
      cb({ platform, layer, row, rowIndex, key, keyIndex, occurrence: nextOccurrence(key.id) });
    });
  });
}

// Each key, then its sub-keys depth-first (sk, multitap, flick), before the next main key.
function descending(cb: (ctx: DeepTouchKeyContext) => void): (ctx: TouchKeyContext) => void {
  return (ctx) => {
    const visit = (key: TouchKeyIR, path: readonly TouchKeyIR[]): void => {
      cb({ ...ctx, key, path });
      for (const sub of touchSubKeys(key)) visit(sub, [...path, key]);
    };
    visit(ctx.key, []);
  };
}

/**
 * Walk every main key in a touch layout, in `platform → layer → row → key` order, invoking `cb`
 * once per key with its full positional context. Does not descend into a key's own
 * `sk`/`multitap`/`flick` sub-keys, a different traversal shape (recursive, not row/column
 * positioned): use {@link walkTouchKeysDeep} when every id in the file must be seen.
 *
 * Counts occurrences as it goes, with one counter per (platform, layer) and in the row-major order
 * `resolveKeyAddress` walks: this walker is why no detector has to keep its own tally, and why
 * none of them can drift from that order.
 */
export function walkTouchKeys(layout: TouchLayoutIR, cb: (ctx: TouchKeyContext) => void): void {
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) walkLayerKeys(platform, layer, cb);
  }
}

/**
 * Walk every key INCLUDING its `sk` / `multitap` / `flick` sub-keys. Separate from
 * {@link walkTouchKeys} rather than an option on it, because the positional context a sub-key sits
 * in is genuinely different: a sub-key has no row/column position of its own, so
 * `rowIndex`/`keyIndex` (and `occurrence`) describe its PARENT. `path` is the chain of ancestor
 * keys, outermost first, empty for a main key; {@link mainKeyOf} turns it back into the
 * addressable main key.
 */
export function walkTouchKeysDeep(
  layout: TouchLayoutIR,
  cb: (ctx: DeepTouchKeyContext) => void,
): void {
  walkTouchKeys(layout, descending(cb));
}

/**
 * The addressable MAIN key for a (possibly sub-)key yielded by {@link walkTouchKeysDeep}:
 * `path[0]` when the walk is inside a sub-entry, otherwise the key itself.
 *
 * Why every finding anchors to a main key: a sub-key has no cell of its own in the grid
 * (`keyGridViewModel.ts` summarizes `sk`/`multitap`/`flick` as annotation *counts* on the parent
 * cell), so a finding addressed to a sub-key would render nowhere. Anchoring to the parent puts it
 * on the cell the author can actually select and act on, and the offending sub-key id is preserved
 * in `fields.keyId` (with `fields.subKeyOf` naming the parent) so the composed copy can still say
 * which longpress entry is at fault.
 */
export function mainKeyOf(key: TouchKeyIR, path: readonly TouchKeyIR[]): TouchKeyIR {
  return path[0] ?? key;
}

function anchorAddress(ctx: TouchKeyContext, path: readonly TouchKeyIR[] = []): string {
  const { platform, layer, key, occurrence } = ctx;
  return touchKeyAddress(platform.id, layer.id, mainKeyOf(key, path).id, occurrence);
}

function placeFields({ key, platform, layer }: TouchKeyContext) {
  return { keyId: key.id, platform: platform.id, layerId: layer.id };
}

function subKeyField(path: readonly TouchKeyIR[]): { subKeyOf?: string } {
  return path[0] ? { subKeyOf: path[0].id } : {};
}

// `sp` absent, 0 (character) or 8 (deadkey-styled, interactive): the classes for which a missing or
// neutralized rule is a defect (0x092 parity). `sp:8` is deadkey-styled and INTERACTIVE, so a dead
// `sp:8` key is exactly as broken as a dead `sp:0` one; under the old `{8,10}` spacer reading,
// `sp:8` keys were treated as inert and skipped. Previously a private helper duplicated in
// `check-18-6-touch-coverage.ts` and engine's `touchKeyDiagnostics.ts`; one exported definition
// now, per FR-040.
export function isProducingKeyClass(sp: number | undefined): boolean {
  return sp === undefined || sp === 0 || isDeadkeyStyledKeyClass(sp);
}

// Exact match, never a case-fold: the convention of `checkReservedKeyId` and
// `applySuppressSemantics`.
function isSentinelId(id: string): boolean {
  return (TOUCH_SENTINEL_KEY_IDS as readonly string[]).includes(id);
}

/** Everything a joined detector needs: rules and layout together. */
export interface TouchKeyDiagnosticInputs {
  readonly ir: KeyboardIR;
  /** The effective (overlay-folded) touch layout. */
  readonly layout: TouchLayoutIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}

// TOUCH_KEY_NO_RULE — 0x092. A `T_XXXX` key has no intrinsic output; it produces only through a
// `.kmn` rule keyed on it, so a key with NO rule at all can be pressed to no effect, invisibly in
// Developer until compile time. The exemptions are the design: each is a real, attested idiom for
// a key that legitimately carries no rule, and without them this detector fires thousands of times
// on the corpus. They are applied in the same order, with the same predicates, as
// `checkTouchKeyNoRule` shipped at T034, each with its own test (T041) so one cannot silently rot.
// Severity is "hint" whenever `ir.raw.length > 0`: an opaque fragment can hold a rule for any key
// and the join cannot prove otherwise. The scope is the WHOLE IR, not the group: a fragment's group
// attribution is precisely what the codec failed to recover when it fell back to `RawKmnFragment`.
// One finding per distinct normalized id, not per occurrence (a `T_` id legitimately appears on
// several layers and platforms), anchored on its first candidate occurrence.
//
// Spec 104 (T006): the test is the production resolver's, per state. The per-occurrence gates
// define the producing class (data-model §1); the id is dead only when every state it is
// exercised in resolves `source === "none"` with empty `ruleRefs`. The `ruleRefs` conjunct is
// where FR-023 arbitrates: contracts §1 lists guard / suppression / transition bindings as
// non-producing, but FR-009/FR-023 define this finding's population as "a producing T_ key
// with no rule", and the spec wins where the two differ. A key with only such bindings is
// wired, not dead, under either reading of §1. What the resolver changes is state-awareness:
// a rule bound only under a modifier state the key's layers never exercise is not wiring.
export function findDeadTouchKeys(inputs: TouchKeyDiagnosticInputs): readonly TouchKeyFinding[] {
  const { ir, layout, ruleIndex } = inputs;
  const hasOpaque = ir.raw.length > 0;
  const candidates = new Map<string, DeepTouchKeyContext[]>();

  walkTouchKeysDeep(layout, (ctx) => {
    const { id, sp, text } = ctx.key;
    // Scope: custom ids only. A `K_` key resolves against the compiled-in keyword table and has a
    // physical position whether or not a rule mentions it.
    //
    // `nextlayer` does not exempt a key. FR-006 classifies by role set: a producing key that
    // also navigates is still a producer, with `nextlayer` carried as a property, and the corpus
    // idiom on producing-class keys is the post-output layer return (the basic_* symbol layers:
    // `T_0031` "1" with `nextlayer: "default"`, which types nothing without a rule and is spec
    // 104's dead-key repair fixture, FR-028). The resolver already says so: such a key resolves
    // `source: "none"` with only a layerSwitch production entry. Pure layer-switch keys are
    // exempted by the gates that actually define them (non-producing `sp` classes, `*frame*`
    // labels, sentinel/reserved ids), not by the mere presence of a layer return. The pre-104
    // blanket exemption from spec 058 hid exactly the basic_* dead producers: a corpus scan finds
    // no switch-only T_ key it protected. Note the engine edit-guard (`wouldBeDeadKey`,
    // keyEditOps.ts) still carries the old exemption: flagged as a follow-up, not silently
    // mirrored, because that surface can hard-block an edit.
    if (
      !isCustomTouchKeyId(id) ||
      !isProducingKeyClass(sp) ||
      isFrameKeyLabel(text) ||
      isRulelessByConvention(id)
    ) {
      return;
    }
    const normalized = normalizeTouchKeyId(id);
    const group = candidates.get(normalized);
    if (group) group.push(ctx);
    else candidates.set(normalized, [ctx]);
  });

  const findings: TouchKeyFinding[] = [];
  for (const group of candidates.values()) {
    // The actual test (spec 104): dead iff the resolver reports no production and no rule in every
    // state this id is exercised in. A `U_` id resolves to `u-decode` (it SELF-OUTPUTS via
    // forUnicodeKeynames), so the old explicit `U_` exemption is now the resolver's own verdict; an
    // unclassified or emulation record likewise never reads as dead.
    const live = group.some(({ key, layer }) => {
      const record = resolveTouchProduction(
        { ir, ruleIndex },
        key,
        touchKeyStateFromLayerId(layer.id),
      );
      return record.source !== "none" || record.ruleRefs.length > 0;
    });
    const first = group[0];
    if (live || !first) continue;

    const keyId = first.key.id;
    const address = anchorAddress(first, first.path);
    const toId = unicodeIdFor(keyId);
    findings.push({
      code: "TOUCH_KEY_NO_RULE",
      severity: hasOpaque ? "hint" : "warning",
      address,
      fields: { ...placeFields(first), hasOpaque, ...subKeyField(first.path) },
      fixes: [
        { kind: "addRule", address, keyId },
        { kind: "convertToUnicodeId", address, keyId, ...(toId === undefined ? {} : { toId }) },
      ],
    });
  }
  return findings;
}

/**
 * `T_0301` → `U_0301`: the one id shape whose `U_` equivalent is recoverable without asking the
 * author, because the `T_` body is already the hex codepoint the `U_` form would encode. Returns
 * `undefined` for every other body (`T_CAM`, `T_alpha`), where inventing a codepoint would be a
 * guess: the fix descriptor then carries no `toId` and the studio prompts instead. Verified
 * through {@link decodeUnicodeKeyId} rather than a bare hex regex, so "is this a valid `U_` id" is
 * answered in exactly one place.
 */
function unicodeIdFor(keyId: string): string | undefined {
  const id = normalizeTouchKeyId(keyId);
  const candidate = `U_${id.slice(2)}`;
  return id.startsWith("T_") && decodeUnicodeKeyId(candidate) !== undefined ? candidate : undefined;
}

/**
 * TOUCH_KEY_RULE_ORPHAN — the inverse defect (Developer has no such check): a rule keyed on a touch
 * key id that no reachable key carries. The author wrote the rule, believes the character works,
 * and nothing anywhere says otherwise. `sil_cameroon_azerty` ships exactly this: a `T_03B1`
 * guard+producing pair whose layout carries only `U_03B1`.
 *
 * Fires only when a touch layout exists (that guard lives in `collectTouchRuleOrphans`). One
 * finding per orphaned id, not per binding: the guard and the producing rule of a pair are ONE
 * defect with ONE fix. `scope: "rule"`, because the subject is a rule and (for the `absent`
 * reason) there is no platform or layer to name. Where a near-miss layout key exists the
 * `renameKey` fix carries that key's REAL address, so the fix is actionable even though the
 * finding itself is not key-anchored.
 */
export function findTouchRuleOrphans(inputs: TouchKeyDiagnosticInputs): readonly TouchKeyFinding[] {
  const { ir, layout, ruleIndex } = inputs;
  const orphans = collectTouchRuleOrphans(ir, ruleIndex);
  if (orphans.length === 0) return [];

  const { allIds } = collectReachableTouchKeyIds(layout);
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  for (const { binding, reason } of orphans) {
    const address = binding.keyIdAsWritten;
    const normalized = normalizeTouchKeyId(address);
    if (reported.has(normalized)) continue;
    reported.add(normalized);

    // The absent reason is where the finding earns its keep: name the near-miss. Prefix swap only
    // (`U_03B1` for a rule on `T_03B1`), because a looser edit-distance search would produce
    // confident-sounding but wrong suggestions, and this is the one near-miss shape with a real,
    // explainable cause: a `U_` id self-outputs BEFORE any rule can run against it, so the layout's
    // `U_03B1` types its character directly and the author's `any(diablock) + [T_03B1] > context`
    // guard never fires. The keyboard "works" and its guard is silently bypassed.
    const nearMissId =
      reason === "absent"
        ? ["U_", "T_", "K_"]
            .filter((prefix) => !normalized.startsWith(prefix))
            .map((prefix) => prefix + normalized.slice(2))
            .find((id) => allIds.has(id))
        : undefined;
    const nearMissAt = nearMissId === undefined ? undefined : firstAddressOfId(layout, nearMissId);

    findings.push({
      code: "TOUCH_KEY_RULE_ORPHAN",
      severity: "warning",
      address,
      scope: "rule",
      fields: {
        keyIdAsWritten: address,
        reason,
        ...(nearMissId === undefined
          ? {}
          : { nearMissId, nearMissSelfOutputs: nearMissId.startsWith("U_") }),
      },
      fixes: [
        nearMissAt === undefined
          ? { kind: "reviewKey", address }
          : { kind: "renameKey", address: nearMissAt, toId: address },
      ],
    });
  }
  return findings;
}

/**
 * Bare (occurrence-less) address of the first main key with this normalized id. Main keys only: a
 * fix must address something the appliers can resolve. Occurrence 0 by construction, and
 * deliberately: "the first" is the whole contract of this helper.
 */
function firstAddressOfId(layout: TouchLayoutIR, normalizedId: string): string | undefined {
  let found: string | undefined;
  walkTouchKeys(layout, ({ platform, layer, key }) => {
    if (found === undefined && normalizeTouchKeyId(key.id) === normalizedId) {
      found = touchKeyAddress(platform.id, layer.id, key.id);
    }
  });
  return found;
}

/**
 * TOUCH_KEY_ID_CASE — the latent case asymmetry. `kmcmplib` interns key names case-insensitively,
 * so a layout key `T_CaseTest` and a rule keyed on `T_CASETEST` compile and work on OUR build.
 * Keyman Developer's validator compares case-sensitively and warns. The file is therefore correct
 * here and reportable there, and an author who never runs Developer would never learn why their
 * keyboard warns in someone else's toolchain. Hint severity, because nothing is broken: it is
 * latent, not wrong.
 *
 * One finding per normalized id, listing every differing rule spelling (comparing against EVERY
 * spelling rather than the first means a file with three inconsistent spellings still reports
 * once, naming them all).
 */
export function findTouchKeyIdCaseMismatches(inputs: {
  readonly layout: TouchLayoutIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}): readonly TouchKeyFinding[] {
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(inputs.layout, (ctx) => {
    const keyId = ctx.key.id;
    const normalized = normalizeTouchKeyId(keyId);
    if (keyId.length === 0 || reported.has(normalized)) return;
    const ruleSpellings = (inputs.ruleIndex.spellings.get(normalized) ?? []).filter(
      (spelling) => spelling !== keyId,
    );
    const toId = ruleSpellings[0];
    if (toId === undefined) return;

    reported.add(normalized);
    const address = anchorAddress(ctx, ctx.path);
    findings.push({
      code: "TOUCH_KEY_ID_CASE",
      severity: "hint",
      address,
      fields: { keyId, ruleSpellings },
      // Renaming the RULE to match the layout is the other direction and the one the Layer C hint
      // suggests in prose; only the layout side is a key edit this overlay can express, so that is
      // the fix offered here.
      fixes: [{ kind: "renameKey", address, toId }],
    });
  });
  return findings;
}

// TOUCH_KEY_DUPLICATE_ID — two main keys with one id within one (platform, layer). A duplicate id
// makes the compiler's key lookup ambiguous: whichever rule matches fires for both keys, so one of
// them behaves as the other. Scope is per (platform, layer) deliberately: the same id on `default`
// and on `shift` is the normal case, not a defect. Reported on the SECOND occurrence only, so N
// copies yield N-1 findings, and the address names THAT key, occurrence and all, so the offered
// `renameKey` renames the copy the finding is about rather than the original it collides with.
// Exempt: sentinel and reserved ids (several `T_BLANK` keys in one layer is the idiom, not a
// collision), blank and spacer classes (a non-interactive key's id is never looked up), and keys
// told apart by a per-key `layer` override, which emit under different modifier states and are
// genuinely two keys. The third exemption is what makes this shippable: ~13,900 corpus findings
// without it, ~1,170 with it. It was unimplementable before the §18 contract change that added
// `TouchKeyIR.layer`, since the parser dropped the field.
export function findDuplicateTouchKeyIds(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) {
      const seen = new Map<string, number>();
      walkLayerKeys(platform, layer, (ctx) => {
        const { id, sp, layer: layerOverride } = ctx.key;
        if (id.length === 0 || isRulelessByConvention(id) || isSpacerKeyClass(sp)) return;
        // NUL separator, the composite-key idiom this codebase already uses (`assignmentMap.ts`,
        // `carve-needed-set.ts`, and the Layer C check this detector replaced): a `layer` override
        // may contain a space, so a space-separated bucket key could collide across buckets.
        // Written as the `\u0000` ESCAPE, never a raw NUL byte: a raw NUL makes git classify this
        // whole file as binary, so every future diff of a dependency-root module renders as `Bin`
        // and cannot be reviewed (`pnpm format` leaves the escape intact).
        const bucket = `${normalizeTouchKeyId(id)}\u0000${layerOverride ?? ""}`;
        const count = (seen.get(bucket) ?? 0) + 1;
        seen.set(bucket, count);
        if (count !== 2) return;

        const address = anchorAddress(ctx);
        findings.push({
          code: "TOUCH_KEY_DUPLICATE_ID",
          severity: "warning",
          address,
          fields: {
            ...placeFields(ctx),
            ...(layerOverride === undefined ? {} : { layerOverride }),
          },
          // A rename is the one mutation this overlay can express: `layer` is deliberately absent
          // from `EditableKeyFields` (keyEditOps.ts), so "set a layer override instead" cannot be
          // offered as a one-click fix and is left to the review path.
          fixes: [
            { kind: "renameKey", address },
            { kind: "reviewKey", address },
          ],
        });
      });
    }
  }
  return findings;
}

/**
 * Upstream `CRequiredKeys` (`keyman/developer/src/kmc-kmn/src/kmw-compiler/constants.ts`), required
 * of every layer of every platform. Cited because the set is easy to guess wrong: it is checked by
 * `ValidateLayoutFile` against a single `FRequiredKeys` accumulator per layer, so it does not vary
 * by platform or layer; writing a per-platform variation here would be inventing a rule upstream
 * does not have.
 */
export const REQUIRED_TOUCH_KEY_IDS = ["K_LOPT", "K_BKSP", "K_ENTER"] as const;

/**
 * TOUCH_KEY_MISSING_REQUIRED_KEYS — 0x093. Descends into sub-keys, matching how upstream
 * accumulates `FRequiredKeys` over every key it visits: a required key provided as a longpress
 * still satisfies the requirement as far as the compiler is concerned.
 *
 * One finding per layer listing all its missing keys, not one per key: they share a cause and a
 * fix. `scope: "layer"`: the subject is a key that is ABSENT, so `address` is the address that key
 * WOULD have (well-formed, and exactly what the fix needs), and it resolves against no cell in the
 * grid.
 */
export function findMissingRequiredTouchKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) {
      const present = new Set<string>();
      walkLayerKeys(
        platform,
        layer,
        descending(({ key }) => present.add(normalizeTouchKeyId(key.id))),
      );
      const missing = REQUIRED_TOUCH_KEY_IDS.filter((id) => !present.has(id));
      const firstMissing = missing[0];
      if (firstMissing === undefined) continue;

      const place = { platform: platform.id, layerId: layer.id };
      const address = touchKeyAddress(platform.id, layer.id, firstMissing);
      findings.push({
        code: "TOUCH_KEY_MISSING_REQUIRED_KEYS",
        severity: "warning",
        address,
        scope: "layer",
        fields: { ...place, missingKeyIds: missing, requiredKeyIds: REQUIRED_TOUCH_KEY_IDS },
        fixes: [{ kind: "addRequiredKeys", address, ...place, keyIds: missing }],
      });
    }
  }
  return findings;
}

// TOUCH_KEY_MISSING_LAYER — 0x091: a `nextlayer` naming a layer its own platform does not declare.
// The key renders and is pressable and nothing happens, or worse, the runtime lands somewhere
// unintended. Declared-layer resolution is per platform, not per file: a layer present on tablet
// does not make a phone `nextlayer` valid. One finding per (layer, missing target), since the same
// dangling target referenced by three keys in one layer is one mistake, anchored on the FIRST key
// carrying it, in walk order.
// Stays a warning, as upstream's is, even though a dangling `nextlayer` makes our own reachability
// BFS under-credit (the BFS only enqueues targets that exist, so every key on the intended layer
// reads as unreachable and its rules read as orphaned): hundreds of corpus keyboards contain
// instances. Escalation belongs in edit-time rejection (T118), which refuses a mutation instead of
// emitting a finding.
export function findMissingTouchLayers(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    const declared = platform.layers.map((layer) => layer.id);
    const reported = new Set<string>();
    const report = (ctx: DeepTouchKeyContext): void => {
      const target = ctx.key.nextlayer;
      const bucket = `${ctx.layer.id}\u0000${target}`;
      if (!target || declared.includes(target) || reported.has(bucket)) return;
      reported.add(bucket);

      const address = anchorAddress(ctx, ctx.path);
      findings.push({
        code: "TOUCH_KEY_MISSING_LAYER",
        severity: "warning",
        address,
        fields: {
          platform: platform.id,
          layerId: ctx.layer.id,
          target,
          declaredLayerIds: declared,
        },
        fixes: [
          { kind: "repointNextlayer", address, from: target, candidates: declared },
          { kind: "removeNextlayer", address },
        ],
      });
    };
    for (const layer of platform.layers) walkLayerKeys(platform, layer, descending(report));
  }
  return findings;
}

/**
 * TOUCH_KEY_UNIDENTIFIED — 0x099 (net-new at T114): a key id the compiler cannot resolve at all:
 * empty, or outside the three prefixes `kmcmplib` knows how to look up (`K_` virtual key, `T_`
 * custom, `U_` self-outputting).
 *
 * Deliberately narrower than upstream's 0x099, and stated rather than quietly capped. Upstream
 * additionally validates a `K_` id against its compiled-in virtual-key name table, so it catches a
 * typo like `K_ENTRE`. This detector does not: contracts has no virtual-key name table
 * (`keyBudget.ts`'s `STOCK_BASE_LAYOUTS` is a per-layout key map, not the vkey vocabulary), and
 * baking a partial one here would produce false positives on every legitimate key it happened to
 * omit, strictly worse than the honest gap. What remains is the prefix test, which is sound in
 * both directions: an id outside `K_`/`T_`/`U_` cannot be resolved by any code path.
 *
 * Non-interactive keys (`sp` 9/10) are exempt for the reason `findDuplicateTouchKeyIds`'s own
 * exemption states: a blank or spacer key's id is never looked up, and an empty id on a spacer is
 * the corpus idiom, not a defect. Deduped per (platform, layer, main key id, id) rather than per id
 * alone: unlike a dead `T_` key (one id, one shared rule gap), an unresolvable id is a property of
 * the key occurrence, and an empty id gives nothing to dedup on anyway.
 */
export function findUnidentifiedTouchKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(layout, (ctx) => {
    const { key, path } = ctx;
    if (isSpacerKeyClass(key.sp) || (key.id.length > 0 && isJoinableKeyId(key.id))) return;
    const place = placeFields(ctx);
    const bucket = [place.platform, place.layerId, mainKeyOf(key, path).id, key.id].join("\u0000");
    if (reported.has(bucket)) return;
    reported.add(bucket);

    const address = anchorAddress(ctx, path);
    findings.push({
      code: "TOUCH_KEY_UNIDENTIFIED",
      severity: "warning",
      address,
      fields: { ...place, empty: key.id.length === 0, ...subKeyField(path) },
      fixes: [{ kind: "renameKey", address }],
    });
  });
  return findings;
}

/**
 * TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL — 0x0A9 (net-new at T114): a `*…*` label on a key that is not a
 * frame key. Keyman draws such a label from its own string table (or as an icon) rather than as
 * literal text, so on a `sp: 0` key the author sees neither their intended glyph nor the frame-key
 * rendering they were reaching for. Frame classes (`sp` 1 and 2) are the legitimate home for the
 * label and are exempt; non-interactive classes (9/10) are exempt too (the key draws no caption to
 * be wrong about), consistent with every other detector here.
 */
export function findSpecialLabelOnNormalKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(layout, (ctx) => {
    const { text, sp } = ctx.key;
    if (text === undefined || !SPECIAL_LABEL_PATTERN.test(text)) return;
    if (sp === 1 || sp === 2 || isSpacerKeyClass(sp)) return;

    const address = anchorAddress(ctx, ctx.path);
    findings.push({
      code: "TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL",
      severity: "warning",
      address,
      fields: { ...placeFields(ctx), text, sp, ...subKeyField(ctx.path) },
      fixes: [
        { kind: "clearSpecialLabel", address, text },
        { kind: "markAsFrameKey", address },
      ],
    });
  });
  return findings;
}

// TOUCH_KEY_HALF_DONE_SUPPRESSION — FR-029c / FR-029e (moved from engine, T101). The compound
// suppress action (join contract §3, FR-029b) applied to one half only:
// - "stillLive": `sp` is 9/10 (the RENDERING half happened) but the id is no reserved sentinel and
//   still has a `.kmn` binding of any role. The OUTPUT half never happened, so the id remains
//   wired wherever it is reachable.
// - "invisibleDead": `sp` is a producing class (absent, 0, or 8 deadkey-styled), so the key LOOKS
//   interactive, but its id is already a reserved sentinel. Striking it does nothing, and nothing
//   on the keycap says so.
// The negative case is the point (FR-029e): a WELL-FORMED suppression, non-interactive `sp`
// paired with a sentinel id, triggers neither branch (the first requires the id NOT be a sentinel,
// the second requires `sp` be a producing class); it is the idiom the join contract's §5.1
// dead-key exemptions exist for (`T_BLANK`, 70 sites on the Cameroon QWERTY canary alone), and it
// must read as silent, not as a finding.
// Severity asymmetry, not a copy-paste of the dead-key downgrade: "invisibleDead" rests on the
// SAME absence-of-rule assumption `findDeadTouchKeys` downgrades under opaque fragments, so it
// downgrades identically. "stillLive" rests on the OPPOSITE fact (`hasAnyBinding` POSITIVELY found
// a binding), which opaque fragments cannot invalidate (they could only hide a binding not yet
// reported, never manufacture a false one), so it stays a warning regardless.
// Main keys only: none of the three operations these branches reason about (`suppress`, `remove`,
// the active-`sp` alternation) can target a sub-key (see `keyEditOps.ts`'s `KeyEditOperation`).
export function findHalfDoneSuppressions(
  layout: TouchLayoutIR,
  ruleIndex: TouchKeyRuleIndex,
): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    const { id, sp } = ctx.key;
    const sentinel = isSentinelId(id);
    const stillLive = isSpacerKeyClass(sp);
    const halfDone = stillLive
      ? !sentinel && hasAnyBinding(ruleIndex, id)
      : sentinel && isProducingKeyClass(sp);
    if (!halfDone) return;
    // 9 (blank) pairs with `T_BLANK`, 10 (spacer) with `T_SPACER`, as `proposeSuppressFields`
    // encodes. `T_NUL` has no `sp` pairing in the minting policy (key-id-policy.md §2's "Gap or
    // blank" row names only `T_SPACER`/`T_BLANK`), so it takes the more conservative 9.
    const spClass = (stillLive ? sp === 9 : id !== "T_SPACER") ? 9 : 10;
    const sentinelId = !stillLive ? id : spClass === 9 ? "T_BLANK" : "T_SPACER";
    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_HALF_DONE_SUPPRESSION",
      severity: !stillLive && ruleIndex.opaqueFragmentCount > 0 ? "hint" : "warning",
      address,
      fields: { kind: stillLive ? "stillLive" : "invisibleDead", keyId: id, sp },
      fixes: [{ kind: "completeSuppression", address, spClass, sentinelId }],
    });
  });
  return findings;
}

// TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH — FR-029d (moved from engine, T102). A main key with a
// `nextlayer` whose `sp` disagrees with research.md R3b's computable rule: 2 (active) on the layer
// it switches to, 1 (frame/inactive) everywhere else. `layerFamilies.ts` is deliberately NOT
// involved: the comparison is a plain string equality between `nextlayer` and the containing
// layer's own id, since `nextlayer` already names a real, canonical layer id. A suppressed
// (blank/spacer) switch key is a deliberate "hide this switch" authoring choice, distinct from the
// active/inactive alternation, and exempt: conflating them would misreport it as "active/inactive
// got it backwards". The address carries its occurrence because `K_SHIFT` twice in one layer is
// attested corpus shape and the `setSp` fix MUTATES the key at this address.
export function findLayerSwitchActiveMismatches(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    const { id, sp, nextlayer } = ctx.key;
    const layerId = ctx.layer.id;
    const expectedSp = nextlayer === layerId ? 2 : 1;
    if (!nextlayer || isSpacerKeyClass(sp) || sp === expectedSp) return;

    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH",
      severity: "warning",
      address,
      fields: { keyId: id, layerId, nextlayer, currentSp: sp, expectedSp },
      fixes: [{ kind: "setSp", address, sp: expectedSp }],
    });
  });
  return findings;
}

// TOUCH_KEY_ROW_CROWDED — spec 065 FR-014; Layer C sibling: check 18.3. This detector owns no
// thresholds: the maximum, the interactive-key predicate and the geometry totals all come from
// `row-metrics.ts`, which `keyboard-lint`'s `check-18-3-keys-per-row.ts` and the studio's
// remove-key proposal also read. That is the point of research D6: before spec 065 the
// phone-10 / tablet-13 pair was written out in two places with a comment asking a future reader to
// keep them in sync. Unruled platforms (`desktop`) produce nothing, because `computeRowMetrics`
// omits `overMaximumBy` for them: the emptiness is a property of the shared table, not a second
// exemption stated here.
// Scope "layer" because a row is not a key: the finding is about a *quantity* of keys, and no
// single cell is at fault. The address anchors to the row's first key (a row with no keys cannot be
// crowded, so the anchor always exists) so the studio can still resolve the finding to a place on
// the grid; `fields.rowIndex` is what the row-level readout keys on. The address carries its
// occurrence: a crowded row's first key is very often one whose id repeats in the layer (`T_BLANK`
// and `T_SPACER` are spelled dozens of times in a single corpus layer), a bare address for a
// repeated id resolves to the FIRST key with that id anywhere in the layer, and `TouchGallery`'s
// `trimRow` handler navigates purely off this address, so without the occurrence, acting on the
// fix could select an unrelated key in an uncrowded row.
// A warning nothing gates on: FR-014 requires that going over the maximum be reported, never
// prevented. An author deliberately building a dense row on a large phone gets told once and is
// left alone.
export function findCrowdedTouchRows(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    if (ctx.keyIndex !== 0) return;
    const { platform, layer, row, rowIndex } = ctx;
    const { interactiveKeyCount, platformMaxKeys, overMaximumBy } = computeRowMetrics(
      row.keys,
      platform.id,
    );
    if (overMaximumBy === undefined) return;

    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_ROW_CROWDED",
      severity: "warning",
      address,
      scope: "layer",
      fields: {
        platform: platform.id,
        layerId: layer.id,
        rowIndex,
        interactiveKeyCount,
        platformMaxKeys,
      },
      fixes: [{ kind: "trimRow", address, rowIndex, overBy: overMaximumBy }],
    });
  });
  return findings;
}

// Every layout/rule-derived diagnostic, in a fixed code order so a consumer's rendering is stable
// across cycles. Excludes `TOUCH_KEY_MIXED_SUPPRESS_REMOVE`, the one code that reads the
// `KeyEditOverlay` rather than a layout: engine's `touchKeyDiagnostics.ts` composes that in
// (`computeAllTouchKeyDiagnostics`), because the overlay type is engine-owned. Pure and synchronous
// by construction (FR-042): the whole function is a join over `inputs`, so a caller can wrap it in
// a `useMemo` inside the existing 300 ms cycle without introducing a second timer.
export function computeTouchKeyDiagnostics(
  inputs: TouchKeyDiagnosticInputs,
): readonly TouchKeyFinding[] {
  const { layout, ruleIndex } = inputs;
  return [
    findDeadTouchKeys(inputs),
    findMissingTouchLayers(layout),
    findUnidentifiedTouchKeys(layout),
    findMissingRequiredTouchKeys(layout),
    findSpecialLabelOnNormalKeys(layout),
    findDuplicateTouchKeyIds(layout),
    findTouchRuleOrphans(inputs),
    findLayerSwitchActiveMismatches(layout),
    findHalfDoneSuppressions(layout, ruleIndex),
    findTouchKeyIdCaseMismatches(inputs),
    findCrowdedTouchRows(layout),
  ].flat();
}

/**
 * Group findings by `address` for the key grid's per-cell lookup (`buildKeyGridViewModel`'s
 * `findingsByAddress`). Every finding is included, including `scope: "layer"`/`"rule"` ones whose
 * address matches no cell: they simply never get looked up by a cell, and the grid's layer-level
 * strip reads them from the flat list instead. Filtering them out here would just move the same
 * decision to two call sites.
 */
export function groupTouchKeyFindingsByAddress(
  findings: readonly TouchKeyFinding[],
): ReadonlyMap<string, readonly TouchKeyFinding[]> {
  const byAddress = new Map<string, TouchKeyFinding[]>();
  for (const finding of findings) {
    const group = byAddress.get(finding.address);
    if (group) group.push(finding);
    else byAddress.set(finding.address, [finding]);
  }
  return byAddress;
}
