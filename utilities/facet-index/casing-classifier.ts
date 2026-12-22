// Casing classifier (spec 041 US1, T010) — script-identity driven.
// keyboard's caps-handling facet is not-applicable (FR-013).
import { buildProducedSet, type KeyboardIR } from "@keyboard-studio/contracts";
import { deriveScriptContext, undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyCasing(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  const [firstProduced] = buildProducedSet(ir);
  if (firstProduced === undefined) return null;
  const ctx = deriveScriptContext(ir, def);
  return {
    value: ctx.casing,
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "content-derived",
    evidenceSize: 1,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: 1,
    notes: `script family ${ctx.scriptFamily ?? "undetermined"}`,
  };
}

export function casingFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no produced characters; script casing undetermined");
}
