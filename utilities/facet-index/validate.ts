// Build-time record validation (spec 070 T025; FR-008; contract X1/X2/X4).
// X1 limits:  the `value` (and every `distribution` key) is within the facet
// validates shape. THE single most important check (FR-008).
// X2 sum:     a `distribution` sums to 1 ± ε when `residue` is absent; a
// X4 outcome↔tier: `analysisOutcome: 'fallback-only'` ⇒ `provenanceTier` is not
import type { Categorization, FacetDefinition } from "./types.js";

const SUM_EPSILON = 1e-6;

export function validateCategorization(
  keyboardId: string,
  def: FacetDefinition,
  cat: Categorization,
): string[] {
  const problems: string[] = [];
  const where = `keyboard "${keyboardId}" facet "${def.id}"`;
  const { values, open, domain } = def.limits;
  const dist = cat.distribution;

  // X1 — value + distribution keys within limits.
  if (["enum", "set", "histogram"].includes(def.valueType) && open !== true && Array.isArray(values)) {
    // Normalize a categorization `value` to the string tokens X1 must membership-check:
    const tokens = [cat.value].flat().filter((v): v is string => typeof v === "string");
    for (const v of tokens) {
      if (!values.includes(v)) problems.push(`X1: ${where} value "${v}" is outside limits.values`);
    }
    for (const key of Object.keys(dist ?? {})) {
      if (!values.includes(key)) problems.push(`X1: ${where} distribution key "${key}" is outside limits.values`);
    }
  } else if (def.valueType === "scalar" && domain) {
    const [min, max] = domain;
    if (typeof cat.value === "number" && (cat.value < min || cat.value > max)) {
      problems.push(`X1: ${where} value ${cat.value} is outside limits.domain [${min}, ${max}]`);
    }
  }

  // X2 — distribution (+ residue) sums to ~1.
  if (dist) {
    let sum = 0;
    for (const share of Object.values(dist)) sum += share;
    sum += cat.residue ?? 0;
    if (Math.abs(sum - 1) > SUM_EPSILON) {
      const residue = cat.residue !== undefined ? " (+ residue)" : "";
      problems.push(`X2: ${where} distribution${residue} sums to ${sum}, expected 1 ± ${SUM_EPSILON}`);
    }
  }

  // X4 — a fallback-only outcome cannot claim content-derived provenance.
  if (cat.analysisOutcome === "fallback-only" && cat.provenanceTier === "content-derived") {
    problems.push(`X4: ${where} analysisOutcome 'fallback-only' is inconsistent with provenanceTier 'content-derived'`);
  }
  return problems;
}
