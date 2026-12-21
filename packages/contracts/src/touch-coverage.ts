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

// Options for computeTouchCoverage (spec 063 FR-005/FR-006): an additive optional third
// argument; absent, behaviour is byte-identical to before.
export interface TouchCoverageOptions {
  // From `buildTouchKeyRuleIndex(ir)`. With it AND `ir`, a key's PRODUCTION is taken from
  // spec 104's production resolver (`resolveTouchProduction`, FR-003) instead of this module's
  // own id-decoding crediting (T025). Absent, or passed without `ir` ⇒ the pre-104 semantics,
  // byte-identical: no resolver is called.
  readonly ruleIndex?: TouchKeyRuleIndex;
  /** The IR the rule index was built from; required with `ruleIndex` for the resolver path. */
  readonly ir?: KeyboardIR;
  /** Also credit the U+25CC-stripped form of a keycap's `text`. Default true. */
  readonly stripDottedCircle?: boolean;
}

// `layerId` is the occurrence context the production resolver is keyed on (FR-001); sub-keys
// inherit their parent's layer.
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
  // Blank (sp:9) and spacer (sp:10) keycaps are never a credit (spec 063 FR-012). Production is
  // the resolver's question alone (spec 104 FR-003, contracts §1 has no sp-class condition);
  // the legacy path has no resolver to defer to, so there the class ends the walk outright.
  const spacer = isSpacerKeyClass(key.sp);
  if (spacer && !resolver) return;

  // Keycap heuristics; `*`-prefixed labels are frame glyphs.
  const labels = spacer ? [] : [key.text, key.output];
  for (const label of labels) {
    if (label !== undefined && label.length > 0 && !label.startsWith("*")) credit(label);
  }

  if (!resolver) {
    const decoded = decodeUnicodeKeyId(key.id);
    if (decoded !== undefined) credit(decoded);
  } else if (key.id.length > 0) {
    // PRODUCTION (spec 104, FR-003/T025): every text production in the record is credited — the
    // set is never collapsed (contracts §1). Rule entries credit per codepoint; the ruled-U_
    // decode fall-through and the `u-decode` / `k-fallback` sources credit the whole output as
    // one unit. Guard / suppresses records carry no text production (the FR-005 property);
    // caps-state K_ keys credit their base char (T022 probe, contracts §5).
    const record = resolveTouchProduction(resolver, key, touchKeyStateFromLayerId(layerId));
    for (const { output, viaFallback } of record.productions) {
      if (output.kind !== "text") continue;
      if (record.source === "rule" && viaFallback !== true) [...output.text].forEach(credit);
      else credit(output.text);
    }
  }

  // ADDITIVE (FR-006): the dotted-circle-stripped keycap, alongside the unstripped text.
  if (!spacer && options.stripDottedCircle !== false && key.text !== undefined && !key.text.startsWith("*")) {
    const stripped = stripDottedCircle(key.text);
    if (stripped !== undefined) credit(stripped);
  }

  for (const sub of touchSubKeys(key)) creditKey(sub, covered, options, layerId);
}

// The FR-008/18.6 "uncovered character" message — the ratified spec 035 T008 format, shared by
// the lint check and the studio TouchGallery FR-008 completion gate.
export function formatUncoveredTouchMessage(char: string): string {
  return `${toUPlusNotation(char)} ${char} has no touch mechanism`;
}

/**
 * Inventory characters no key on a layer reachable from `default` covers (NFC-compared).
 * `options` is additive (spec 063 FR-005): omitted, the result equals the two-argument behaviour.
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
