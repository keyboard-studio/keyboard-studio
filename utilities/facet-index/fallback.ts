/**
 * Script fallback chain (spec 070 T017; FR-004) — used when content analysis
 * is unavailable: `classifyScript` returned null (no concretely-scripted
 * output) or `parse()` threw entirely.
 *
 * Walks: declared-metadata (an explicit script subtag already present in a
 * declared BCP47 language tag) -> default-fallback (langtags' default script
 * for the declared language) -> undetermined (no signal at all).
 *
 * `analysisOutcome` is always `'fallback-only'` here — by construction this
 * module runs only when a keyboard's facet record has no content evidence,
 * regardless of the keyboard's overall parse/opaque status. `provenanceTier`
 * is always `'declared-metadata'` or `'default-fallback'`, never
 * `'content-derived'` (enforces cross-check X4: fallback-only outcome implies
 * a non-content-derived tier).
 */
import { getLanguageDefaults } from "../../packages/engine/src/langtags/index.js";
import type { Categorization, ConfidenceClass, FacetDefinition, ProvenanceTier } from "./types.js";

export interface DeclaredMetadata {
  /** Declared BCP47 language tags, e.g. from a keyboard's .kps `<Language ID="...">` entries. */
  bcp47Tags: string[];
  /**
   * An explicit script subtag already found in a declared tag (e.g. "Deva"
   * from "hi-Deva"), or null/absent when none of the declared tags carry one.
   * The caller (build-index.ts) is responsible for extracting this from the
   * scanned .kps.
   */
  declaredScript?: string | null;
}

/** The reserved sentinel value emitted at tier 3 (no eligible signal at all). */
export const UNDETERMINED = "undetermined";

export function deriveScriptFallback(meta: DeclaredMetadata, def: FacetDefinition): Categorization {
  const { open, values } = def.limits;
  // A fallback tier may only emit a value the facet's closed set actually admits
  // (X1). A declared or default script that is not histogram-eligible — a special
  // ISO-15924 pseudo-code (Zsym/Zmth/Zxxx/…) or any code outside limits.values —
  // is not a usable script signal here, so we fall THROUGH to the next tier rather
  // than emit an out-of-limits value. `undetermined` (the reserved sentinel) is
  // always admitted, so tier 3 is always valid. An `open` facet admits anything.
  const eligible = (script: string | null | undefined): script is string =>
    !!script && (open === true || !Array.isArray(values) || values.includes(script));
  const result = (value: string, provenanceTier: ProvenanceTier, confidenceClass: ConfidenceClass): Categorization => ({
    value,
    distribution: { [value]: 1 },
    confidence: null, // the (single-value) distribution carries the likelihood
    confidenceClass,
    provenanceTier,
    evidenceSize: 0, // no character evidence at this tier
    analyzedCoverage: 0, // no content was analyzable to reach this tier's value
    analysisOutcome: "fallback-only",
  });
  // Tier 1: declared-metadata.
  if (eligible(meta.declaredScript)) return result(meta.declaredScript, "declared-metadata", "confident");
  // Tier 2: default-fallback (langtags default script for the declared language).
  for (const tag of meta.bcp47Tags) {
    const script = getLanguageDefaults(tag.split("-")[0]!.toLowerCase())?.defaultScript;
    if (eligible(script)) return result(script, "default-fallback", "mixed");
  }
  // Tier 3: undetermined — no eligible declared script and no resolvable language default.
  return result(UNDETERMINED, "default-fallback", "undetermined");
}
