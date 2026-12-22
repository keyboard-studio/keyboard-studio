// Script fallback chain (spec 070 T017; FR-004) — used when content analysis
// `'content-derived'` (enforces cross-check X4: fallback-only outcome implies
import { getLanguageDefaults } from "../../packages/engine/src/langtags/index.js";
import type { Categorization, ConfidenceClass, FacetDefinition, ProvenanceTier } from "./types.js";

export interface DeclaredMetadata {
  bcp47Tags: string[];
  declaredScript?: string | null;
}

export const UNDETERMINED = "undetermined";

export function deriveScriptFallback(meta: DeclaredMetadata, def: FacetDefinition): Categorization {
  const { open, values } = def.limits;
  // (X1). A declared or default script that is not histogram-eligible — a special
  const eligible = (script: string | null | undefined): script is string =>
    !!script && (open === true || !Array.isArray(values) || values.includes(script));
  const result = (value: string, provenanceTier: ProvenanceTier, confidenceClass: ConfidenceClass): Categorization => ({
    value,
    distribution: { [value]: 1 },
    confidence: null,
    confidenceClass,
    provenanceTier,
    evidenceSize: 0,
    analyzedCoverage: 0,
    analysisOutcome: "fallback-only",
  });
  if (eligible(meta.declaredScript)) return result(meta.declaredScript, "declared-metadata", "confident");
  for (const tag of meta.bcp47Tags) {
    const script = getLanguageDefaults(tag.split("-")[0]!.toLowerCase())?.defaultScript;
    if (eligible(script)) return result(script, "default-fallback", "mixed");
  }
  return result(UNDETERMINED, "default-fallback", "undetermined");
}
