// Added-char-count classifier (spec 043 US1, T011) — character-content archetype.
// — `buildProducedSet(ir)` unioned with the spec-040 base-layout fall-through
// `data/base-layouts.json` (FR-011, research Decision 2). No character walk is
// The emitted `value` is the spec-§7 axis-A1 BAND (tiny/small/medium/large/
// Band boundaries follow spec §7 axis A1 (tiny <5 / small 5–20 / medium 20–100
import { buildProducedSet, type KeyboardIR, type Scale } from "@keyboard-studio/contracts";
import { loadBaseLayoutTable, leakedChars, hasBaseLayerRuleSurface, DEFAULT_BASELAYOUT } from "./base-layout.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// canonical `Scale` (spec 045) rather than independently redeclared, so this
export type A1Band = Scale;

// Contiguous axis-A1 band for a non-negative added-char count (spec §7 A1).
export function a1Band(count: number): A1Band {
  return count < 5 ? "tiny" : count < 20 ? "small" : count < 100 ? "medium" : count < 300 ? "large" : "massive";
}

export function classifyAddedCharCount(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  // unioned with the spec-040 base-layout fall-through leak — but only when the
  // base has a desktop base-layer rule surface, exactly as spec 040 gates the
  const produced = new Set([...buildProducedSet(ir), ...(hasBaseLayerRuleSurface(ir) ? leakedChars(ir) : [])]);
  if (produced.size === 0) return null;
  const stock = new Set(loadBaseLayoutTable().get(DEFAULT_BASELAYOUT)?.values());
  const count = [...produced].filter((ch) => !stock.has(ch)).length;
  const opaque = ir.raw.length > 0;
  return {
    value: a1Band(count),
    confidence: null,
    confidenceClass: opaque ? "mixed" : "confident",
    provenanceTier: "content-derived",
    evidenceSize: count,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: opaque ? "partially" : "fully",
    consistency: 1,
    notes: `${count} character(s) added beyond stock ${DEFAULT_BASELAYOUT} (axis A1 band: ${a1Band(count)})`,
  };
}

export function addedCharCountFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no produced characters (empty/opaque-only or parse failure); added-char count undetermined");
}
