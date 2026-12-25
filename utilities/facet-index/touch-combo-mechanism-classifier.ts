/**
 * Touch combo-mechanism classifier (spec 041 US2, T024) — touch-layout evidence.
 *
 * `valueType: histogram`, values ∈ {key, layer, longpress, flick, multitap}: the
 * distribution of mechanisms the keyboard's `.keyman-touch-layout` uses to expose
 * a character to a touch typist. Read from the touch layout directly (FR-021), it
 * is independent of the desktop `.kmn` recognizer.
 *
 * Starter reading (documented): every touch key is bucketed by the affordance it
 * offers — a longpress popup (`sk`), a flick, a multitap, a layer switch
 * (`nextlayer`), or, failing all of those, a direct character key. The
 * distribution is the share of each mechanism over those occurrences; the
 * dominant mechanism is the reported `value` and `consistency` is its share. A
 * keyboard with no touch layout is `notApplicable` (FR-022, AS-1) — never a
 * forced value.
 *
 * Both `classify` and the fallback delegate to one derivation so a keyboard whose
 * desktop `.kmn` failed to parse (IR unavailable → the shell skips `classify`)
 * still gets its touch facet from the layout artifact.
 */
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { notApplicableMeasurement, CONFIDENT_CONSISTENCY } from "./measurement.js";
import { readTouchLayout, comboMechanismCounts, touchCategorization } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

function deriveTouchComboMechanism(kb: ScannedKeyboard): Categorization {
  const model = readTouchLayout(kb);
  if (model === null) return notApplicableMeasurement("no .keyman-touch-layout; touch-combo-mechanism not applicable");
  // Sorted lexicographically for determinism (FR-006).
  const entries = (Object.entries(comboMechanismCounts(model)) as [string, number][]).sort((a, b) => a[0].localeCompare(b[0]));
  let total = 0;
  for (const [, count] of entries) total += count;
  if (total === 0) return notApplicableMeasurement("touch layout has no classifiable keys");

  const distribution: Record<string, number> = {};
  let value = "";
  let consistency = 0;
  for (const [mechanism, count] of entries) {
    distribution[mechanism] = count / total;
    if (count / total > consistency) [value, consistency] = [mechanism, count / total];
  }
  return touchCategorization({
    value,
    distribution,
    evidenceSize: total,
    consistency,
    confidenceClass: consistency >= CONFIDENT_CONSISTENCY ? "confident" : "mixed",
  });
}

export function classifyTouchComboMechanism(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  void ir;
  void def;
  return deriveTouchComboMechanism(kb);
}

export function touchComboMechanismFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  return deriveTouchComboMechanism(kb);
}
