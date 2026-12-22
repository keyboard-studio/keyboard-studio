// Combining-mark-repertoire classifier (spec 043 US2, T030) — character-content
// (FR-021, data-model).
// The guard consumes the durable `keyboard.script-family` facet (FR-032) via
import { buildProducedSet, type KeyboardIR } from "@keyboard-studio/contracts";
import { notApplicableMeasurement, undeterminedFallback } from "./measurement.js";
import { deriveScriptFamily } from "./script-family-classifier.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyCombiningMarkRepertoire(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  const family = deriveScriptFamily(ir, def);
  if (family === null) return null;
  if (family === "syllabary" || family === "logographic") {
    return notApplicableMeasurement(
      `script family ${family} composes whole syllables/morphemes; a combining-mark repertoire does not apply`,
    );
  }
  const marks = [...new Set(buildProducedSet(ir))].filter((ch) => /\p{M}/u.test(ch)).sort();
  return {
    value: marks,
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "content-derived",
    evidenceSize: marks.length,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: 1,
    notes:
      marks.length > 0
        ? `${marks.length} inputtable combining mark(s) on a ${family} base`
        : `${family} base with no inputtable combining marks`,
  };
}

export function combiningMarkRepertoireFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no concretely-scripted output (empty/opaque-only or parse failure); combining-mark repertoire undetermined");
}
