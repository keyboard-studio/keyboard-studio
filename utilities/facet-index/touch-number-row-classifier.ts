/**
 * Touch number-row classifier (spec 041 US2, T025) — touch-layout evidence.
 *
 * `valueType: enum`, values ∈ {absent, digits, letters, mixed}: whether the
 * keyboard's `.keyman-touch-layout` shows a dedicated number-row slot and what it
 * carries. Read from the touch layout directly (FR-021), independent of the
 * desktop `.kmn`.
 *
 * The slot detection + digit/letter classification live in touch-layout.ts
 * (`classifyNumberRow`, unit-tested there); this classifier is the thin
 * registration wrapper that maps "no touch layout" to `notApplicable` (FR-022)
 * and otherwise surfaces the single classified value at consistency 1.
 */

import type { KeyboardIR } from "@keyboard-studio/contracts";
import { notApplicableMeasurement } from "./measurement.js";
import { readTouchLayout, classifyNumberRow, touchCategorization } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyTouchNumberRow(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  void ir;
  return touchNumberRowFallback(kb, def);
}

/** Both the content and fallback tiers read the same touch layout, so they share this path. */
export function touchNumberRowFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const model = readTouchLayout(kb);
  if (model === null) return notApplicableMeasurement("no .keyman-touch-layout; touch-number-row not applicable");
  return touchCategorization({ value: classifyNumberRow(model), evidenceSize: 1, consistency: 1 });
}
