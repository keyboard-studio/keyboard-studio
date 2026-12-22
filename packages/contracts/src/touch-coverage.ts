// touch-coverage — canonical touch-surface coverage traversal (FR-008/SC-003, spec 035), shared
// by the engine (`touchCoverage`) and the `@keymanapp/keyboard-lint` `KM_LINT_TOUCH_UNCOVERED`
// check; keyboard-lint cannot import engine (dependency-cruiser's `lint-not-to-engine` rule,
// spec §10) — the same precedent as `buildProducedSet` for the §18.6 desktop check.
//
// Spec 104 (T025): when a rule index is supplied, id-derived and rule-derived crediting no
// longer happens here at all — production comes from the one resolver (`touchProduction.ts`,
// FR-003), per key occurrence and layer state. The text/output credits are keycap heuristics,
// not production, and are unchanged in both paths.
//
// The walk mirrors TouchGallery's `detectedChars` memo (text/output/sk/multitap/flick, skipping
// "*"-labels), but additionally restricts it to *reachable* layers (the "default" layer plus any
// layer reachable via a chain of `nextlayer` references) and decodes `U_<HEX>[_<HEX>]*` key ids
// into the character(s) they encode.
//
// Multi-codepoint U_ ids (Keyman 15+): a touch key id may carry more than one underscore-separated
// hex group (e.g. `U_0061_0303`, base + combining mark). Each group is validated and decoded
// independently, then concatenated — the caller's own NFC normalization (both consumers already
// normalize on insertion/comparison) folds the result to its precomposed form.
//
// @see specs/035-mobile-touch-derivation/contracts/simplification.md

import type { KeyboardIR, TouchLayoutIR, TouchKeyIR } from "./keyboard-ir.js";
import { toUPlusNotation } from "./utils/charUtils.js";
import type { TouchKeyRuleIndex } from "./touch-key-rule-join.js";
import { resolveTouchProduction, touchKeyStateFromLayerId } from "./touchProduction.js";
import { decodeUnicodeKeyId, isSpacerKeyClass, stripDottedCircle } from "./touch-key-ids.js";
import { reachableTouchLayers, touchSubKeys } from "./touch-layer-walk.js";

export {
  DOTTED_CIRCLE,
  decodeUnicodeKeyId,
  isDeadkeyStyledKeyClass,
  isFrameKeyClass,
  isSpacerKeyClass,
  stripDottedCircle,
} from "./touch-key-ids.js";

export interface TouchCoverageResult {
  /** Inventory chars with zero reachable touch mechanism. Empty means SC-003 is satisfied. */
  uncovered: readonly string[];
}

// Options for computeTouchCoverage (spec 063 FR-005/FR-006). Passed as an optional THIRD
// POSITIONAL argument rather than replacing the signature: this function is public from contracts
// with four call sites plus its own suite, and an additive optional argument keeps every existing
// test green as a regression lock while making each call site's migration visible in review.
// Absent the argument, behaviour is byte-identical to before this feature.
export interface TouchCoverageOptions {
  // From `buildTouchKeyRuleIndex(ir)`. With it AND `ir`, a key's PRODUCTION is taken from
  // spec 104's production resolver (`resolveTouchProduction`, FR-003) instead of this module's
  // own id-decoding + rule-join crediting. That is the whole fix, twice over: a `T_0300` key
  // labelled `◌̀`, whose output lives entirely in a `.kmn` rule, previously read as covering
  // nothing; and coverage must not keep a second production model standing beside the resolver
  // (T025). The keycap-text credits (text / output / dotted-circle strip) are NOT production and
  // stay coverage's own additive heuristics.
  //
  // Absent ⇒ the pre-104 semantics, byte-identical: no resolver is called and the legacy
  // text/output/U_-decode crediting runs exactly as before. An index passed WITHOUT `ir` also
  // takes the legacy path: the resolver reads rule outputs and deadkey names through the IR, so an
  // index-only caller gets defined legacy behaviour rather than a crash. Call sites that build the
  // index from an IR should pass both.
  readonly ruleIndex?: TouchKeyRuleIndex;
  /** The IR the rule index was built from; required with `ruleIndex` for the resolver path. */
  readonly ir?: KeyboardIR;
  /**
   * Additively credit a U+25CC-stripped form of a keycap's `text`. Default true. See
   * {@link stripDottedCircle} for why this is narrow and purely additive.
   */
  readonly stripDottedCircle?: boolean;
}

// Credits every char produced by a key and its sk/multitap/flick sub-keys. It builds the full
// covered set once per layout, then tests every inventory char against it (see
// `computeTouchCoverage`); inverting that into "for each inventory char, ask every key" would
// trade one O(keys) pass for an O(inventory * keys) one for no behavioral gain.
//
// `layerId` is the occurrence context the production resolver is keyed on (FR-001); sub-keys
// inherit their parent's platform/layer.
function creditKey(
  key: TouchKeyIR,
  covered: Set<string>,
  options: TouchCoverageOptions,
  layerId: string,
): void {
  const credit = (text: string): void => {
    covered.add(text.normalize("NFC"));
  };
  const { ir, ruleIndex } = options;
  const resolver = ir !== undefined && ruleIndex !== undefined ? { ir, ruleIndex } : undefined;
  // Blank (sp:9) and spacer (sp:10) keycaps are never a credit: a blank key's text is layout
  // dressing, not production (Cameroon's T_BLANK sites carry " ", which spec 063 FR-012 stopped
  // crediting as a produced space), so the text/output credits and the dotted-circle strip are
  // suppressed for this class in both paths. sp:8 is deadkey-STYLED, not a spacer, and IS credited
  // (see isSpacerKeyClass's doc for the corrected enum).
  //
  // Production is the resolver's question alone (spec 104 FR-003): contracts §1 defines rule /
  // u-decode / k-fallback production by id family, bindings and state with no sp-class condition,
  // and the resolver's arm order already yields `none` for a spacer-class key with no rule and no
  // applicable fallback, so taking its verdict cannot resurrect a blank key. Preempting it here
  // kept a second production model standing beside the resolver, and the corpus caught it (T021
  // arm 2): ruled sp:9 K_ keys emitting bidi controls, sp:9/10 K_ keys on the fallback, and sp:10
  // U_ keys on the decode were all resolver-produced yet uncredited. The legacy path has no
  // resolver to defer to, so there the class still ends the walk outright.
  const spacer = isSpacerKeyClass(key.sp);
  if (spacer && !resolver) return;

  // Keycap heuristics; `*`-prefixed labels are frame glyphs.
  const labels = spacer ? [] : [key.text, key.output];
  for (const label of labels) {
    if (label !== undefined && label.length > 0 && !label.startsWith("*")) credit(label);
  }

  if (!resolver) {
    // LEGACY (no rule index, or an index without its IR): the pre-104 crediting. A decoded
    // `U_<HEX>[_<HEX>]*` id is the only id-derived credit; no rule production is visible at all.
    const decoded = decodeUnicodeKeyId(key.id);
    if (decoded !== undefined) credit(decoded);
  } else if (key.id.length > 0) {
    // PRODUCTION (spec 104, FR-003/T025): every text production in the record is credited — the
    // set is never collapsed (contracts §1). Rule entries credit per codepoint; the ruled-U_
    // decode fall-through and the `u-decode` / `k-fallback` sources credit the whole output as
    // one unit. Crediting shape follows the entry, preserving two pre-104 precedents:
    //   - rule entries: per codepoint (the join's `produced` set was per-char), so a rule emitting
    //     "FCFA" covers F, C, F, A but not the string;
    //   - a multi-codepoint U_ id (and the `viaFallback` decode of a ruled `U_` key, a no-rule-
    //     matches fall-through) is one mechanism whose NFC form is the covered char. Pre-104 the
    //     joined path credited both a ruled `U_` key's rule output AND its decode.
    // `k-fallback` crediting is NEW in 104: an unruled `K_` key on a state-0/SHIFT layer produces
    // its US base char whether or not its keycap says so (named as a verdict change in the T025
    // tests). Guard / suppresses / transitions-only records carry no text production, so a guard
    // rule's re-emitted context can never be miscredited — the FR-005 property, now the
    // resolver's by construction. Deadkey and layer-switch productions, and `unknown`, credit
    // nothing. Caps-state K_ keys are not `unknown` since the T022 probe settled contracts §5: they
    // return their base-char text production and credit it like any k-fallback key.
    const record = resolveTouchProduction(resolver, key, touchKeyStateFromLayerId(layerId));
    for (const { output, viaFallback } of record.productions) {
      if (output.kind !== "text") continue;
      if (record.source === "rule" && viaFallback !== true) [...output.text].forEach(credit);
      else credit(output.text);
    }
  }

  // ADDITIVE (FR-006): the dotted-circle-stripped keycap, credited alongside the unstripped text,
  // never in place of it. Skipped for a `*`-prefixed frame label and for the spacer/blank class.
  if (!spacer && options.stripDottedCircle !== false && key.text !== undefined && !key.text.startsWith("*")) {
    const stripped = stripDottedCircle(key.text);
    if (stripped !== undefined) credit(stripped);
  }

  // The occurrence context is passed DOWN into every sub-key, so an `sk` / `multitap` / `flick`
  // entry resolves identically to a main key. A `U_` longpress usually self-outputs, but a
  // `T_`-id sub-key does not, and omitting the resolver here would under-credit exactly those.
  for (const sub of touchSubKeys(key)) creditKey(sub, covered, options, layerId);
}

// The FR-008/18.6 "uncovered character" message — the ratified spec 035 T008 format
// `U+XXXX <char> has no touch mechanism` (no trailing punctuation; callers append their own),
// shared by the `KM_LINT_TOUCH_UNCOVERED` check (check-18-6-touch-coverage.ts) and the studio
// TouchGallery FR-008 completion gate so the two phrasings cannot drift.
export function formatUncoveredTouchMessage(char: string): string {
  return `${toUPlusNotation(char)} ${char} has no touch mechanism`;
}

/**
 * Inventory characters no key on a layer reachable from `default` covers (NFC-compared). Pure: no
 * mutation of `layout`/`inventory`, no I/O.
 *
 * `options` is additive (spec 063 FR-005): omitted, the result is byte-identical to the pre-058
 * two-argument behaviour, pinned by a regression test; that equivalence is what let the four call
 * sites migrate one visible line at a time. All four DID migrate in the same change: leaving any
 * one on the unjoined path defeats the fix.
 */
export function computeTouchCoverage(
  layout: TouchLayoutIR,
  inventory: readonly string[],
  options: TouchCoverageOptions = {},
): TouchCoverageResult {
  const covered = new Set<string>();
  for (const platform of layout.platforms) {
    for (const layer of reachableTouchLayers(platform)) {
      for (const row of layer.rows) {
        for (const key of row.keys) creditKey(key, covered, options, layer.id);
      }
    }
  }
  return { uncovered: inventory.filter((char) => !covered.has(char.normalize("NFC"))) };
}
