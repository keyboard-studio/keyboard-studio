// Primary-strategy classifier (spec 043 US1, T010) — rule-structure archetype.
// The base's OWN dominant spec-§7 input-method strategy: the mode (arg-max) of
// into a distribution — here we take its arg-max instead (research Decision 3).
// is the single dominant value a selector ranks a base by (SC-006). A TIE across
// the tied set in `notes` — never silently resolved (FR-010).
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import { CONFIDENT_DOMINANT_SHARE, strategyRuleTally } from "./strategy-tally.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyPrimaryStrategy(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const tally = strategyRuleTally(ir);
  if (tally.size === 0) return null;
  let total = 0;
  for (const count of tally.values()) total += count;
  const top = Math.max(...tally.values());
  const leaders = [...tally.keys()].filter((id) => tally.get(id) === top).sort();
  const tie = leaders.length > 1;
  return {
    value: tie ? "mixed" : leaders[0],
    confidence: null,
    confidenceClass: !tie && top / total >= CONFIDENT_DOMINANT_SHARE ? "confident" : "mixed",
    provenanceTier: "content-derived",
    evidenceSize: total,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: top / total,
    notes: tie
      ? `tie across ${leaders.join(", ")} at ${top} owned rule(s) each; recorded as mixed (recognizer covers S-01/S-02 as of v1)`
      : `dominant of ${tally.size} recognized strateg${tally.size === 1 ? "y" : "ies"}; recognizer covers S-01/S-02 as of v1`,
  };
}

// for a strategy fingerprint (research Decision 3 / spec 037 D7) — package
export function primaryStrategyFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no recognized strategy (no rules, parse failure, or dominant strategy in residue); primary strategy undetermined");
}
