/**
 * modifierCombos — shared vocabulary for arbitrary desktop modifier COMBOS
 * used by the generalized S-08 "modifier_as_layer_switch" mechanism.
 *
 * A combo is a set of up to four {@link ModifierToken}s, at most one drawn
 * from each of four mutually-exclusive families (see {@link MODIFIER_EXCLUSIONS}):
 *   - SHIFT (no exclusions besides itself)
 *   - the ctrl family:  CTRL, RCTRL, LCTRL
 *   - the alt family:   ALT, RALT, LALT
 *   - the caps family:  CAPS, NCAPS
 * LCTRL is a first-class chooseable token (mechanism-gallery product
 * decision — the picker offers it once the working keyboard already uses
 * chiral ctrl; see `computeModifierPool` in MechanismGallery.tsx).
 *
 * This module is the single place that:
 *   - validates/canonicalizes a combo (dedupe + stable order + exclusion
 *     check + chirality-unification fold — see below),
 *   - converts a combo to/from the `.kmn` `[TOK1 TOK2 K_X]` bracket notation,
 *   - maps a combo to its `.keyman-touch-layout` layer id — CAPS is a
 *     genuine navigable touch layer (real shipped `.keyman-touch-layout`
 *     files ship `caps`/`rightalt-caps`/`symbol-caps`; see
 *     `comboToTouchLayerId`'s doc), so no combo returns `null` here,
 *   - maps a combo to its `.kvks` `shift="..."` token (or `null`, same CAPS
 *     restriction),
 *   - scans a {@link KeyboardIR} for the modifier tokens / combos already in
 *     use, generalizing scaffoldTouchLayout.ts's `classifyModifiers` (which
 *     stays untouched — it buckets into the fixed 3-layer touch template and
 *     has its own callers),
 *   - computes the reachability constraint a combo-builder UI needs
 *     (`addableTouchLayerTokens`/`optionsForTouchLayerSlot`) to only let an
 *     author assemble a combo already present in a reported set (e.g.
 *     TouchGallery's layer builder, constrained against
 *     `collectLayerCombosInUse`'s own report of what the desktop keyboard
 *     already uses).
 *
 * `canonicalizeCombo` applies one normalizing step AFTER the exclusion
 * check, so a combo that reaches it is already guaranteed
 * exclusion-consistent (at most one token per family):
 *   - Chirality unification: a combo mixing a GENERIC ctrl-or-alt token
 *     (CTRL/ALT) with a CHIRAL ctrl-or-alt token (RCTRL/RALT/LALT, plus raw
 *     spellings LCTRL/LEFTCTRL/RIGHTCTRL/LEFTALT/RIGHTALT recognized before
 *     the `ModifierToken` narrowing filter) is kmcmplib-invalid
 *     (`KM_WARN_KMCMP_4202659`: "contains Ctrl,Alt and
 *     LCtrl,LAlt,RCtrl,RAlt sets of modifiers. Use only one or the other set
 *     for web target") and can never be delivered by a physical keypress
 *     either (hardware/OS delivers either all-chiral bits or the all-generic
 *     K_CTRLFLAG/K_ALTFLAG pair, never a mix). On such a mix, every chiral
 *     ctrl/alt token is demoted to its generic form — see
 *     {@link unifyChiralityWords} — rather than picking one side, because the
 *     resulting all-generic combo (e.g. `[CTRL ALT]`) matches BOTH a genuine
 *     physical Ctrl+Alt press and a Windows AltGr ghost via Keyman core's
 *     `IsEquivalentShift`. A combo carrying ONLY chiral tokens (no generic
 *     CTRL/ALT present) — e.g. `[RALT]` alone or the valid all-chiral
 *     `[LCTRL RALT]` — is left untouched.
 * `canonicalizeCombo` itself is purely mechanical (dedupe -> exclusion check
 * -> chirality unification -> sort) and never touches NCAPS: a bare `NCAPS`
 * combo is a legitimately distinct combo now (`["NCAPS"]` stays `["NCAPS"]`,
 * it does NOT collapse to `[]`). Folding a caps-pair-shaped `NCAPS` combo
 * down to its non-caps combo — the behavior the picker/emitted-`.kmn` case
 * still wants, since `buildStartRuleLines`/`buildCasePairRuleLines`
 * (shiftRules.ts) always emit an `NCAPS`/`CAPS` sibling pair with identical
 * non-caps modifiers — is a SEPARATE, sibling-aware step: see
 * {@link foldCasePairCombo}, used by the IR-scanning functions below
 * (`collectLayerCombosInUse`/`buildComboKeyMap`) instead of calling
 * `canonicalizeCombo` directly. A standalone imported `[NCAPS K_X]` rule
 * with no `[CAPS K_X]` sibling is a real distinct combo (round-trip
 * fidelity) rather than being silently reclassified as the base/default
 * combo.
 */

import type { KeyboardIR, IRRule, ModifierToken, StoreItem } from "@keyboard-studio/contracts";
import { ruleContextElements } from "../shared/rule-shape.js";
import { findStoreExact } from "../ir-query/index.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Defined in contracts (spec 117: `LayerCombo` is persisted in `kmn-edits`);
// re-exported so existing engine imports keep working.
export type { ModifierToken };

/**
 * Canonical emission order (spec-confirmed, compiler-irrelevant but must be
 * stable): SHIFT, then the ctrl family, then the alt family, then the caps
 * family. Because each family contributes at most one token to a valid
 * combo (see {@link MODIFIER_EXCLUSIONS}), this also fully determines combo
 * ordering — no two tokens from the same family can coexist to fight over
 * intra-family order.
 */
const CANONICAL_ORDER: readonly ModifierToken[] = [
  "SHIFT",
  "CTRL",
  "RCTRL",
  "LCTRL",
  "ALT",
  "RALT",
  "LALT",
  "CAPS",
  "NCAPS",
];

const MODIFIER_TOKEN_SET: ReadonlySet<string> = new Set(CANONICAL_ORDER);

function isModifierToken(value: string): value is ModifierToken {
  return MODIFIER_TOKEN_SET.has(value);
}

/**
 * Exclusion matrix (GATE-confirmed): choosing a token removes it (self) and
 * its family-mates from later dropdown slots. Symmetric and self-inclusive —
 * every token's own entry always includes itself.
 */
export const MODIFIER_EXCLUSIONS: Record<ModifierToken, readonly ModifierToken[]> = {
  SHIFT: ["SHIFT"],
  CAPS: ["CAPS", "NCAPS"],
  NCAPS: ["NCAPS", "CAPS"],
  ALT: ["ALT", "RALT", "LALT"],
  RALT: ["RALT", "LALT", "ALT"],
  LALT: ["LALT", "RALT", "ALT"],
  CTRL: ["CTRL", "RCTRL", "LCTRL"],
  RCTRL: ["RCTRL", "CTRL", "LCTRL"],
  LCTRL: ["LCTRL", "CTRL", "RCTRL"],
};

// ---------------------------------------------------------------------------
// Chirality unification — see module doc. A combo mixing a GENERIC ctrl/alt
// token with a CHIRAL one is kmcmplib-invalid and physically undeliverable;
// demote the chiral ctrl/alt tokens to generic so the combo becomes valid.
// ---------------------------------------------------------------------------

/** Generic ctrl/alt words — the family-neutral tokens a mix normalizes onto. */
const GENERIC_CTRL_ALT_WORDS: ReadonlySet<string> = new Set(["CTRL", "ALT"]);

/**
 * Chiral ctrl-family words — deliberately broader than the canonical
 * `ModifierToken` spellings alone: LEFTCTRL/RIGHTCTRL are long-form raw
 * spellings the codec can parse from `.kmn` text even though only
 * LCTRL/RCTRL are the canonical chooseable tokens. Recognizing the long
 * forms here (before `isModifierToken`/`normalizeModifierWord` would
 * otherwise silently drop them) prevents a raw `[LEFTCTRL ALT K_X]` rule
 * from misreading as bare generic ALT.
 */
const CHIRAL_CTRL_WORDS: ReadonlySet<string> = new Set([
  "LCTRL",
  "RCTRL",
  "LEFTCTRL",
  "RIGHTCTRL",
]);

/** Chiral alt-family words — RIGHTALT/LEFTALT are the long-form spellings. */
const CHIRAL_ALT_WORDS: ReadonlySet<string> = new Set(["LALT", "RALT", "LEFTALT", "RIGHTALT"]);

function demoteChiralCtrlAltWord(word: string): string {
  if (CHIRAL_CTRL_WORDS.has(word)) return "CTRL";
  if (CHIRAL_ALT_WORDS.has(word)) return "ALT";
  return word;
}

/**
 * Demote every chiral ctrl/alt word to its generic form IF the combo mixes a
 * generic ctrl/alt token (CTRL or ALT) with a chiral one — a no-op otherwise,
 * in particular for a combo carrying ONLY chiral tokens (no generic present),
 * which is left untouched (e.g. `[RALT]` alone, or the valid all-chiral
 * `[LCTRL RALT]`). Operates on raw strings so it can run both on `.kmn`/IR
 * text (before the `ModifierToken` narrowing filter drops an unrecognized
 * LCTRL) and, via {@link unifyChirality}, on already-typed combos (the
 * picker's path).
 */
function unifyChiralityWords(words: readonly string[]): string[] {
  const hasGeneric = words.some((w) => GENERIC_CTRL_ALT_WORDS.has(w));
  const hasChiral = words.some((w) => CHIRAL_CTRL_WORDS.has(w) || CHIRAL_ALT_WORDS.has(w));
  if (!hasGeneric || !hasChiral) return [...words];
  return words.map(demoteChiralCtrlAltWord);
}

/**
 * Typed wrapper around {@link unifyChiralityWords} for `canonicalizeCombo`'s
 * already-`ModifierToken[]` input. The cast is safe: the function only ever
 * maps input members to other `ModifierToken` values (CTRL/ALT) or leaves
 * them as-is.
 */
function unifyChirality(tokens: readonly ModifierToken[]): ModifierToken[] {
  return unifyChiralityWords(tokens) as ModifierToken[];
}

// ---------------------------------------------------------------------------
// Canonicalization
// ---------------------------------------------------------------------------

/**
 * Dedupe and order a modifier combo canonically (see {@link CANONICAL_ORDER}),
 * after applying chirality unification (see module doc). Purely mechanical —
 * does NOT fold or strip NCAPS; a bare `["NCAPS"]` combo is returned as-is.
 * Callers that need the case-pair-aware NCAPS fold (IR scanning) use
 * {@link foldCasePairCombo} instead.
 *
 * @throws if two mutually-exclusive tokens (per {@link MODIFIER_EXCLUSIONS})
 *         are both present — this can only happen for a hand-built or
 *         corrupted combo; a combo produced by the mechanism gallery's own
 *         dropdown exclusion logic can never reach this state. Checked
 *         BEFORE the normalization below, so a combo that reaches it is
 *         already guaranteed to carry at most one token per family.
 */
export function canonicalizeCombo(tokens: readonly ModifierToken[]): ModifierToken[] {
  const unique = [...new Set(tokens)];
  for (const token of unique) {
    for (const excluded of MODIFIER_EXCLUSIONS[token]) {
      if (excluded === token) continue;
      if (unique.includes(excluded)) {
        throw new Error(
          `modifierCombos: "${token}" and "${excluded}" are mutually exclusive and cannot combine`,
        );
      }
    }
  }

  const unified = [...new Set(unifyChirality(unique))];

  return unified.sort(
    (a, b) => CANONICAL_ORDER.indexOf(a) - CANONICAL_ORDER.indexOf(b),
  );
}

function comboJoinKey(tokens: readonly ModifierToken[]): string {
  return tokens.join("+");
}

// ---------------------------------------------------------------------------
// .kmn `[TOK1 TOK2 K_X]` bracket notation
// ---------------------------------------------------------------------------

/** Build a `.kmn` vkey-bracket spec, e.g. `comboToKeySpec(["SHIFT","RALT"], "K_X")` → `"[SHIFT RALT K_X]"`. */
export function comboToKeySpec(tokens: readonly ModifierToken[], vkey: string): string {
  const canon = canonicalizeCombo(tokens);
  return `[${[...canon, vkey].join(" ")}]`;
}

/**
 * Parse a `.kmn` vkey-bracket spec (e.g. `"[SHIFT RALT K_X]"`, or a bare
 * `"[K_X]"`) into its canonicalized token list and vkey name.
 *
 * Returns `null` when there is no bracket group or it contains no vkey.
 * Unrecognized modifier words (e.g. a stray `LCTRL`/`RSHIFT` the codec can
 * parse but this module's gallery doesn't offer) are silently dropped rather
 * than rejected, matching the pre-existing `parseLastTokenFromBracket`
 * tolerance in applyKeycapLabelsToVfs.ts.
 */
export function parseKeySpec(spec: string): { tokens: ModifierToken[]; vkey: string } | null {
  const bracketMatch = /\[([^\]]+)\]/.exec(spec);
  if (!bracketMatch) return null;

  const parts = (bracketMatch[1] ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;

  const vkey = parts[parts.length - 1] ?? "";
  if (!vkey) return null;

  // Unify a raw generic+chiral ctrl/alt mix (including a hand-written LCTRL —
  // see unifyChiralityWords) BEFORE the ModifierToken narrowing filter below,
  // which would otherwise silently drop an unrecognized LCTRL and misread
  // the rule as bare generic ALT (or, for a pure-chiral pairing with no
  // generic present, leave it alone — see module doc).
  const rawWords = unifyChiralityWords(parts.slice(0, -1));
  const rawTokens = rawWords.filter(isModifierToken);
  return { tokens: canonicalizeCombo(rawTokens), vkey };
}

// ---------------------------------------------------------------------------
// Touch layer id mapping
// ---------------------------------------------------------------------------

/**
 * Per-token id fragment used to build a combo's touch layer id.
 *
 * Exported so the layer-family decomposition can read the fragment vocabulary
 * out of the one place that defines it rather than re-listing it. Note the map
 * is deliberately NOT injective — both `ALT` and `LALT` render as `"alt"` — so
 * no true inverse of {@link comboToTouchLayerId} exists; decomposition returns
 * a CANONICAL token set, not a round-trip of the original combo.
 */
export const TOUCH_ID_FRAGMENT: Partial<Record<ModifierToken, string>> = {
  SHIFT: "shift",
  CTRL: "ctrl",
  RCTRL: "rightctrl",
  LCTRL: "leftctrl",
  ALT: "alt",
  RALT: "rightalt",
  LALT: "alt",
  CAPS: "caps",
  // NCAPS can now reach this function directly (canonicalizeCombo no longer
  // strips it — see module doc / foldCasePairCombo) for a standalone
  // imported `[NCAPS K_X]` rule with no CAPS sibling. No corpus-attested
  // ".keyman-touch-layout" ever ships an NCAPS-only layer (there is no
  // caps-off-only touch surface distinct from "default"), so this fragment
  // is unattested but needed so such a combo still produces a stable,
  // non-undefined id instead of joining an `undefined` fragment.
  NCAPS: "ncaps",
};

/**
 * Precedence order for joining a combo's tokens into a `.keyman-touch-layout`
 * layer id — mirrors the LIVE embedded KeymanWeb engine's own navigable-
 * layer-id construction, `Layouts.getLayerId` (vendored at
 * simulator/vendor/keyman/engine/keyboard/keyboards/defaultLayouts.ts),
 * which checks bit flags in ascending value order: LCTRLFLAG, RCTRLFLAG,
 * LALTFLAG, RALTFLAG, K_SHIFTFLAG, K_CTRLFLAG, K_ALTFLAG — so the KMW-derived
 * order here is LCTRL, RCTRL, LALT, RALT, SHIFT, CTRL, ALT. CAPS is appended
 * LAST: it isn't part of `getLayerId`'s bit-flag computation at all (caps is
 * entered via an explicit `nextlayer:'caps'` switch, not a modifier-state
 * number — see defaultLayouts.ts's `dfltShiftToCaps`), but real shipped
 * `.keyman-touch-layout` corpus data attests CAPS trailing every other
 * fragment (`rightalt-caps`, never `caps-rightalt`) — see
 * applyTouchAssignmentsToRawJson.test.ts's sil_cameroon_qwerty fixture.
 *
 * This is DELIBERATELY DIFFERENT from {@link CANONICAL_ORDER} (SHIFT, then
 * the ctrl family, then the alt family), which governs the `.kmn` bracket
 * notation and the `.kvks` shift token — both of those follow their own,
 * separately-verified corpus convention (see comboToKvksShiftToken's doc),
 * not the KMW runtime's bit order. The original bug was exactly this: the
 * touch-layer-id builder used to reuse CANONICAL_ORDER instead of this order.
 *
 * NCAPS is appended LAST, after CAPS — same rationale (not part of
 * `getLayerId`'s bit computation at all) and same family position as CAPS in
 * {@link CANONICAL_ORDER}. Unattested in any real corpus fixture (see
 * TOUCH_ID_FRAGMENT's doc) but needed for stable ordering of a standalone
 * NCAPS-bearing combo mixed with other tokens (e.g. `["RALT","NCAPS"]`).
 *
 * Exported so the layer-family decomposition orders its canonical token set by
 * lifting this order rather than re-deriving it. Re-deriving would put a second
 * copy of the KMW bit-order convention in the tree, and the original bug in
 * this module was exactly a second copy of an ordering convention going stale.
 */
export const TOUCH_LAYER_PRECEDENCE_ORDER: readonly ModifierToken[] = [
  "LCTRL",
  "RCTRL",
  "LALT",
  "RALT",
  "SHIFT",
  "CTRL",
  "ALT",
  "CAPS",
  "NCAPS",
];

/**
 * Map a combo to its `.keyman-touch-layout` layer id.
 *
 * CAPS is a genuine navigable touch layer — real shipped
 * `.keyman-touch-layout` files ship `caps`/`rightalt-caps`/`symbol-caps` as
 * distinct layers (KMW `defaultLayouts.ts`'s `dfltShiftToCaps`,
 * `nextlayer:'caps'`; corpus fixture
 * applyTouchAssignmentsToRawJson.test.ts's sil_cameroon_qwerty), so a
 * CAPS-bearing combo produces a real id here, never `null`. (An earlier
 * version of this function treated CAPS as desktop-only and returned
 * `null` — that was the bug: it made a CAPS layer's character functional on
 * desktop but invisible in the touch/OSK preview.) NCAPS is NOT stripped by
 * {@link canonicalizeCombo} (see module doc) — a standalone NCAPS-bearing
 * combo (no CAPS sibling to fold against, per {@link foldCasePairCombo})
 * produces its own distinct id here (e.g. `["NCAPS"]` -> `"ncaps"`) rather
 * than collapsing to `"default"`.
 *
 * Tokens are joined in {@link TOUCH_LAYER_PRECEDENCE_ORDER} order — every id
 * this produces has been verified to reproduce the full set of ids this
 * module used to hand-code as "attested corpus fact" (see
 * modifierCombos.test.ts), so that lookup table has been removed as
 * redundant; this is now the single source of truth for the id.
 */
export function comboToTouchLayerId(tokens: readonly ModifierToken[]): string | null {
  const canon = canonicalizeCombo(tokens);
  if (canon.length === 0) return "default";

  const ordered = [...canon].sort(
    (a, b) => TOUCH_LAYER_PRECEDENCE_ORDER.indexOf(a) - TOUCH_LAYER_PRECEDENCE_ORDER.indexOf(b),
  );
  return ordered.map((t) => TOUCH_ID_FRAGMENT[t]).join("-");
}

// ---------------------------------------------------------------------------
// .kvks shift-token mapping
// ---------------------------------------------------------------------------

/**
 * Per-token `.kvks` `shift="..."` fragment.
 *
 * `LCTRL: "LC"` follows the established L-prefix symmetric convention
 * (`LALT` → `"LA"`, itself corpus-attested — see comboToKvksShiftToken's
 * doc) rather than an independently corpus-attested value: LCTRL was not
 * previously an offered `ModifierToken`, so no shipped `.kvks` file was
 * scanned for it. Needed so a combo carrying LCTRL never joins an
 * `undefined` fragment into the token string.
 */
const KVKS_FRAGMENT: Partial<Record<ModifierToken, string>> = {
  SHIFT: "S",
  CTRL: "C",
  RCTRL: "RC",
  LCTRL: "LC",
  ALT: "A",
  RALT: "RA",
  LALT: "LA",
};

/**
 * Map a combo to its `.kvks` `<layer shift="...">` token, e.g.
 * `["SHIFT","RALT"]` → `"SRA"` (matching the pre-existing hard-coded
 * RA/SRA convention exactly, since {@link CANONICAL_ORDER} sorts SHIFT
 * before the ctrl family before the alt family — independently confirmed
 * against shipped `.kvks` corpus data, e.g. `"SCA"`/`"SRCRA"`/`"SLA"`. Unlike
 * {@link comboToTouchLayerId}, this does NOT follow the live KMW engine's
 * bit-precedence order — the two surfaces use different conventions).
 *
 * Returns `null` for any combo containing CAPS OR NCAPS — `.kvks` has no
 * caps-lock-state layer (on OR off) of its own; a CAPS/NCAPS-including combo
 * has no distinct desktop OSK keycap of its own (mirrors `parseS01RuleLine`'s
 * CAPS-line skip). Unlike {@link comboToTouchLayerId}, NCAPS is never a
 * genuine distinct `.kvks` layer either way, so this guard nulls it out
 * rather than assigning it its own token.
 */
export function comboToKvksShiftToken(tokens: readonly ModifierToken[]): string | null {
  const canon = canonicalizeCombo(tokens);
  if (canon.includes("CAPS") || canon.includes("NCAPS")) return null;

  return canon.map((t) => KVKS_FRAGMENT[t]).join("");
}

/**
 * Inverse of {@link comboToKvksShiftToken} for layer ids shared by layout
 * charts, Layer C `data-states` checks, and the no-`.kvks` fallback path:
 * parse a run-together `.kvks` `shift="…"` token (e.g. `"SRA"`) into the same
 * id {@link comboToTouchLayerId} would produce for that combo
 * (`"rightalt-shift"`). Longer fragments match first so `RA` is not read as
 * `R`+`A`. An empty / whitespace-only token is `"default"`; a string with no
 * recognised fragments passes through lower-cased so an unusual layer is
 * never flagged as phantom.
 *
 * One helper, one naming convention — chart filenames no longer change
 * depending on whether a `.kvks` file happened to be present.
 */
const KVKS_SHIFT_TOKEN_RE = /LC|RC|LA|RA|S|C|A/g;

const KVKS_TOKEN_TO_MODIFIER: Record<string, ModifierToken> = {
  S: "SHIFT",
  C: "CTRL",
  RC: "RCTRL",
  LC: "LCTRL",
  A: "ALT",
  RA: "RALT",
  LA: "LALT",
};

export function kvksShiftTokenToLayerId(shift: string): string {
  const trimmed = shift.trim();
  if (trimmed === "") return "default";

  const matched: ModifierToken[] = [];
  for (const m of trimmed.toUpperCase().matchAll(KVKS_SHIFT_TOKEN_RE)) {
    const tok = KVKS_TOKEN_TO_MODIFIER[m[0]!];
    if (tok !== undefined) matched.push(tok);
  }
  if (matched.length === 0) return trimmed.toLowerCase();

  return comboToTouchLayerId([...new Set(matched)]) ?? "default";
}

/** @deprecated Alias — prefer {@link kvksShiftTokenToLayerId}. */
export const kvksShiftTokenToHelpLayerId = kvksShiftTokenToLayerId;

// ---------------------------------------------------------------------------
// IR scanning — generalized from scaffoldTouchLayout.ts's classifyModifiers
// ---------------------------------------------------------------------------

/** `RIGHTALT` is a defensive alias scaffoldTouchLayout.ts also recognizes. */
function normalizeModifierWord(word: string): ModifierToken | undefined {
  if (word === "RIGHTALT") return "RALT";
  return isModifierToken(word) ? word : undefined;
}

/** Extract the raw (unordered, pre-exclusion-check) modifier set of a rule's vkey context element(s). */
function extractRuleModifiers(rule: IRRule): ModifierToken[] {
  const found = new Set<ModifierToken>();
  for (const el of ruleContextElements(rule)) {
    if (el.kind !== "vkey") continue;
    // Unify a raw generic+chiral ctrl/alt mix before the normalizeModifierWord
    // narrowing below — same rationale as parseKeySpec: an existing
    // hand-written `[LCTRL ALT K_X]` rule must not be misread as bare
    // generic ALT once LCTRL is silently dropped.
    for (const mod of unifyChiralityWords(el.modifiers)) {
      const token = normalizeModifierWord(mod);
      if (token) found.add(token);
    }
  }
  return [...found];
}

function extractRuleVkey(rule: IRRule): string | undefined {
  for (const el of ruleContextElements(rule)) {
    if (el.kind === "vkey") return el.name;
  }
  return undefined;
}

/** True when the rule's context requires a (numeric or named) deadkey. */
function ruleContextHasDeadkey(rule: IRRule): boolean {
  return ruleContextElements(rule).some((el) => el.kind === "deadkey" || el.kind === "namedDeadkey");
}

/**
 * Concatenate the *leading run* of consecutive `kind:"char"` output elements
 * (e.g. a digraph or a base+combining-mark sequence emitted as two literals)
 * rather than returning only the first one — the same "assume a single/first
 * output element" bug shape scaffoldTouchLayout.ts's `charOutputText` fixed
 * for the fixed 3-layer template; this is `buildComboKeyMap`'s sibling for
 * arbitrary modifier-combo layers, so it needs the identical fix. Stops at
 * the first non-char element (a deadkey/index/etc. mid-output changes the
 * rule's meaning). Returns undefined when the rule produces no leading
 * literal character(s).
 */
function firstRuleCharOutput(rule: IRRule): string | undefined {
  let text = "";
  for (const el of rule.output) {
    if (el.kind !== "char") break;
    text += el.value;
  }
  return text.length > 0 ? text : undefined;
}

/**
 * Resolve a rule's canonicalized combo for IR-scanning purposes, folding an
 * NCAPS-bearing combo down to its non-caps form when — and only when — a
 * sibling rule in the SAME group targets the SAME vkey with the identical
 * non-caps modifier set plus CAPS: the exact shape `buildStartRuleLines`/
 * `buildCasePairRuleLines` (shiftRules.ts) emit for a CAPS-handling
 * case-pair quad (e.g. `+ [NCAPS K_E] > ...` alongside `+ [CAPS K_E] > ...`).
 * This preserves the pre-existing case-pair reporting behavior (the two
 * rules are two states of one logical "layer", not two distinct ones).
 *
 * When no such sibling exists, the standalone NCAPS combo is a legitimately
 * DISTINCT combo — e.g. an imported keyboard with only `[NCAPS K_X]` and no
 * `[CAPS K_X]` counterpart — and is returned with NCAPS retained (round-trip
 * fidelity; see module doc).
 *
 * Returns `[]` for a rule whose raw modifiers are internally
 * exclusion-inconsistent (cannot come from a `.kmn` source kmcmplib would
 * have accepted) rather than throwing, matching this module's other
 * defensive IR-scan skips.
 *
 * @param rule       The rule whose combo is being resolved.
 * @param groupRules The rules of the SAME group as `rule` (sibling visibility).
 */
function foldCasePairCombo(
  rule: IRRule,
  groupRules: readonly IRRule[],
): ModifierToken[] {
  let combo: ModifierToken[];
  try {
    combo = canonicalizeCombo(extractRuleModifiers(rule));
  } catch {
    return [];
  }
  if (!combo.includes("NCAPS")) return combo;

  const vkey = extractRuleVkey(rule);
  if (vkey === undefined) return combo;

  // CAPS sits immediately before NCAPS in CANONICAL_ORDER, so replacing
  // NCAPS with CAPS in an already-canonical combo stays canonically ordered.
  const nonCapsCombo = combo.filter((t) => t !== "NCAPS");
  const expectedSiblingKey = comboJoinKey([...nonCapsCombo, "CAPS"]);

  const hasCapsSibling = groupRules.some((sibling) => {
    if (sibling === rule) return false;
    if (extractRuleVkey(sibling) !== vkey) return false;
    let siblingCombo: ModifierToken[];
    try {
      siblingCombo = canonicalizeCombo(extractRuleModifiers(sibling));
    } catch {
      return false;
    }
    return comboJoinKey(siblingCombo) === expectedSiblingKey;
  });

  return hasCapsSibling ? nonCapsCombo : combo;
}

// ---------------------------------------------------------------------------
// `any(store) > index(store, N)` store-indirection resolution — the shape
// the production S-08 pattern uses (content/patterns/desktop-input/
// modifier-as-layer-switch.yaml) instead of one `[MODS VKEY] > 'char'` rule
// per key. Mirrors collectCharContributors.ts's store/index resolution
// approach (walk `ir.stores` by name, pair positions), generalized here to
// also recover each entry's modifier combo.
// ---------------------------------------------------------------------------

/**
 * Resolve a single store item that names a key (with or without modifiers)
 * into its combo tokens + vkey, or `null` for an item that isn't a key-spec
 * entry (e.g. the bare `any` marker).
 *
 * A modifier-free bracket (`[K_E]`) parses to a typed `{kind:"vkey"}` store
 * item (parse.ts's parseStoreItems) — resolved here with an empty token list.
 * A modifier-bearing bracket (`[SHIFT RALT K_E]`) has no typed StoreItem
 * representation (the locked `StoreItem` union has no modifiers field), so
 * the codec preserves it verbatim as `{kind:"raw"}` — resolved here by
 * re-parsing that text through {@link parseKeySpec}.
 */
function resolveStoreKeyItem(item: StoreItem): { tokens: ModifierToken[]; vkey: string } | null {
  if (item.kind === "vkey") return { tokens: [], vkey: item.name };
  if (item.kind === "raw") return parseKeySpec(item.text);
  return null;
}

/** One resolved position of an `any(inputStore) > index(outputStore, N)` rule. */
interface AnyIndexEntry {
  tokens: ModifierToken[];
  vkey: string;
  /** `undefined` when the output store has no char at the matching position. */
  char: string | undefined;
}

/**
 * Resolve the `any(store) > index(store, N)` store-indirection form into
 * per-position combo/vkey/char entries, positionally pairing each entry in
 * the `any()` store with the same-position entry in the `index()` store
 * (KMN's `index(store, N)` here always refers back to the sole `any()`
 * context group, so position i of the input store maps to position i of the
 * output store). Returns `[]` for rules that aren't this shape — including
 * ordinary per-key `[MODS VKEY] > 'char'` rules, which extractRuleModifiers/
 * extractRuleVkey already handle directly.
 */
function resolveAnyIndexEntries(ir: KeyboardIR, rule: IRRule): AnyIndexEntry[] {
  const anyEl = ruleContextElements(rule).find(
    (el): el is Extract<IRRule["context"][number], { kind: "any" }> => el.kind === "any",
  );
  if (!anyEl) return [];

  const indexEl = rule.output.find(
    (el): el is Extract<IRRule["output"][number], { kind: "index" }> => el.kind === "index",
  );

  const inputStore = findStoreExact(ir, anyEl.storeRef);
  if (!inputStore) return [];
  const outputStore = indexEl ? findStoreExact(ir, indexEl.storeRef) : undefined;

  const entries: AnyIndexEntry[] = [];
  for (let i = 0; i < inputStore.items.length; i++) {
    const item = inputStore.items[i];
    if (!item) continue;

    const resolved = resolveStoreKeyItem(item);
    if (!resolved) continue;

    let tokens: ModifierToken[];
    try {
      tokens = canonicalizeCombo(resolved.tokens);
    } catch {
      continue;
    }

    const outItem = outputStore?.items[i];
    const char = outItem?.kind === "char" ? outItem.value : undefined;

    entries.push({ tokens, vkey: resolved.vkey, char });
  }
  return entries;
}

/**
 * Collect every distinct {@link ModifierToken} used anywhere in the IR's
 * (non-readonly) rule groups — both from direct `[MODS VKEY] > 'char'` rules
 * and from the `any(store) > index(store, N)` store-indirection form (see
 * {@link resolveAnyIndexEntries}).
 */
export function collectModifierTokensInUse(ir: KeyboardIR): Set<ModifierToken> {
  const result = new Set<ModifierToken>();
  for (const group of ir.groups) {
    if (group.readonly) continue;
    for (const rule of group.rules) {
      for (const token of extractRuleModifiers(rule)) result.add(token);
      for (const entry of resolveAnyIndexEntries(ir, rule)) {
        for (const token of entry.tokens) result.add(token);
      }
    }
  }
  return result;
}

/**
 * Collect every distinct modifier combo (canonicalized, deduplicated) used
 * anywhere in the IR's (non-readonly) rule groups — the desktop-side
 * "layers" a keyboard's rules already imply, generalized beyond
 * scaffoldTouchLayout's fixed default/shift/altgr buckets.
 *
 * Rules whose raw modifier set is internally exclusion-inconsistent (which
 * cannot come from a `.kmn` source kmcmplib would have accepted) are skipped
 * defensively rather than thrown on during this read-only scan ({@link
 * foldCasePairCombo} already returns `[]` for those). Also reports combos
 * that exist only inside `any(store) > index(store, N)` rules — the
 * store-indirection form the production S-08 pattern uses (see
 * {@link resolveAnyIndexEntries}) — not just direct per-key rules.
 *
 * Uses {@link foldCasePairCombo} (not `canonicalizeCombo` directly) for
 * direct per-key rules so a standalone imported NCAPS combo is reported as
 * its own distinct combo, while a CAPS-handling case-pair quad still folds
 * to one combo (see that function's doc).
 */
export function collectLayerCombosInUse(ir: KeyboardIR): ModifierToken[][] {
  const seen = new Set<string>();
  const combos: ModifierToken[][] = [];

  const addCombo = (canon: ModifierToken[]): void => {
    const key = comboJoinKey(canon);
    if (seen.has(key)) return;
    seen.add(key);
    combos.push(canon);
  };

  for (const group of ir.groups) {
    if (group.readonly) continue;
    for (const rule of group.rules) {
      const combo = foldCasePairCombo(rule, group.rules);
      if (combo.length > 0) addCombo(combo);

      for (const entry of resolveAnyIndexEntries(ir, rule)) {
        if (entry.tokens.length === 0) continue; // no-modifier entry is not a "layer" combo
        addCombo(entry.tokens);
      }
    }
  }

  return combos;
}

// ---------------------------------------------------------------------------
// Combo-reachability constraint — shared by any picker that must only let an
// author assemble a combo already present in a reported set (e.g. the touch
// gallery's layer builder constraining against `collectLayerCombosInUse`'s
// report, mirroring MechanismGallery's S-08 "Layer + key" card's own
// raltTokens/optionsForRaltSlot, whose pool there is the free/constructible
// `computeModifierPool` rather than a fixed reported set).
// ---------------------------------------------------------------------------

/**
 * Tokens that can legally extend `selectedSoFar` toward AT LEAST ONE combo in
 * `validCombos` (e.g. as returned by {@link collectLayerCombosInUse}). A
 * token `t` is offered when some combo in `validCombos` is a superset of
 * `selectedSoFar ∪ {t}`: picking `t` next still leaves at least one valid
 * combo reachable. Extending toward a combo that does NOT already contain
 * everything picked so far would be a dead end, so those combos are skipped.
 * Already-chosen tokens and their {@link MODIFIER_EXCLUSIONS} conflicts are
 * excluded too.
 */
export function addableTouchLayerTokens(
  selectedSoFar: ReadonlySet<ModifierToken>,
  validCombos: readonly (readonly ModifierToken[])[],
): ModifierToken[] {
  const excluded = new Set<ModifierToken>();
  for (const t of selectedSoFar) {
    for (const e of MODIFIER_EXCLUSIONS[t]) excluded.add(e);
  }
  const addable = new Set<ModifierToken>();
  for (const combo of validCombos) {
    if (![...selectedSoFar].every((t) => combo.includes(t))) continue;
    for (const t of combo) {
      if (selectedSoFar.has(t) || excluded.has(t)) continue;
      addable.add(t);
    }
  }
  return [...addable];
}

/**
 * Per-slot option pool for slot `index` of a combo builder — the tokens
 * addable given only the EARLIER slots' chosen values. One-directional:
 * earlier slots constrain later ones, never the reverse.
 */
export function optionsForTouchLayerSlot(
  validCombos: readonly (readonly ModifierToken[])[],
  tokens: readonly (ModifierToken | "")[],
  index: number,
): ModifierToken[] {
  const selectedSoFar = new Set<ModifierToken>();
  for (let i = 0; i < index; i++) {
    const t = tokens[i];
    if (t !== undefined && t !== "") selectedSoFar.add(t);
  }
  return addableTouchLayerTokens(selectedSoFar, validCombos);
}

/**
 * Build a (vkey → output char) map for rules matching EXACTLY the given
 * combo — the per-combo generalization of scaffoldTouchLayout's `buildKeyMap`
 * (which buckets into "default"/"shift"/"altgr" instead of an arbitrary
 * combo). First-wins per vkey, same as `buildKeyMap`.
 *
 * Resolves both direct `+ [MODS VKEY] > 'char'` rules and the `any(store) >
 * index(store, N)` store-indirection form the production S-08 pattern uses
 * (see {@link resolveAnyIndexEntries}) — a single store can mix entries
 * across several combos (e.g. some RALT-only, some SHIFT+RALT), so each
 * entry's own combo is checked against `combo` individually.
 *
 * Uses {@link foldCasePairCombo} (not `canonicalizeCombo` directly) for
 * direct per-key rules, so a `combo` requested with NCAPS retained (a
 * standalone imported NCAPS rule) or without it (a folded case-pair combo)
 * both resolve consistently with {@link collectLayerCombosInUse}'s reporting.
 *
 * @param combo Canonicalized combo (as returned by {@link collectLayerCombosInUse}
 *              or {@link parseKeySpec}).
 */
export function buildComboKeyMap(
  ir: KeyboardIR,
  combo: readonly ModifierToken[],
): Map<string, string> {
  const targetKey = comboJoinKey(combo);
  const map = new Map<string, string>();

  for (const group of ir.groups) {
    if (group.readonly) continue;
    for (const rule of group.rules) {
      const vkey = extractRuleVkey(rule);
      if (vkey) {
        // A rule that needs a deadkey in context (`dk(1) + [K_SPACE] > ';'`)
        // is not what the bare key types, so it must not label the key.
        if (ruleContextHasDeadkey(rule)) continue;
        const canon = foldCasePairCombo(rule, group.rules);
        if (comboJoinKey(canon) !== targetKey) continue;

        const char = firstRuleCharOutput(rule);
        if (!char) continue;

        if (!map.has(vkey)) map.set(vkey, char);
        continue;
      }

      // Store-indirection form: `+ any(store) > index(store, N)`.
      for (const entry of resolveAnyIndexEntries(ir, rule)) {
        if (comboJoinKey(entry.tokens) !== targetKey) continue;
        if (entry.char === undefined) continue;
        if (!map.has(entry.vkey)) map.set(entry.vkey, entry.char);
      }
    }
  }

  return map;
}
