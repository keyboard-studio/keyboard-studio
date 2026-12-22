// Spare-key-budget classifier (spec 043 US2, T031) — rule-structure archetype.
// {many, ralt-only, fully-booked} (FR-022, data-model). Read from how saturated
// not AltGr) are excluded — they are not available placement slots (FR-022).
// **Spec 052 (FR-016): this classifier is now a thin DELEGATE.** The measurement
// index cannot report different answers for the same base (SC-008). Everything
import { measureKeyBudget, type KeyboardIR, type KeyBudgetBand } from "@keyboard-studio/contracts";
import { undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export type SpareKeyBudget = KeyBudgetBand;

export function classifySpareKeyBudget(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const budget = measureKeyBudget(ir);
  if (budget === null) return null;
  return {
    value: budget.band,
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "content-derived",
    evidenceSize: budget.planes.shiftBound + budget.planes.altgrBound,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: 1,
    notes: budget.notes,
  };
}

export function spareKeyBudgetFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no physical-key rules (empty/opaque-only or parse failure); spare-key budget undetermined");
}
