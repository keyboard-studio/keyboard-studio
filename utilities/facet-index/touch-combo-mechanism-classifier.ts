// Touch combo-mechanism classifier (spec 041 US2, T024) — touch-layout evidence.
// a character to a touch typist. Read from the touch layout directly (FR-021), it
// keyboard with no touch layout is `notApplicable` (FR-022, AS-1) — never a
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { notApplicableMeasurement, CONFIDENT_CONSISTENCY } from "./measurement.js";
import { readTouchLayout, comboMechanismCounts, touchCategorization } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

function deriveTouchComboMechanism(kb: ScannedKeyboard): Categorization {
  const model = readTouchLayout(kb);
  if (model === null) return notApplicableMeasurement("no .keyman-touch-layout; touch-combo-mechanism not applicable");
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
