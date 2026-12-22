// Strategy-fingerprint classifier (spec 037 US2, T018/T019) — rule-structure
// archetype. Fingerprints a keyboard by the spec-§7 input-method strategies its
// `residue` is a first-class field, never a distribution key (037 FR-012): the
// Stability (FR-013): the fingerprint is a function of the PARSED rule
import { ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { CONFIDENT_DOMINANT_SHARE, strategyRuleTally } from "./strategy-tally.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const CONFIDENT_MAX_RESIDUE = 0.2;
const EPSILON = 1e-9;

export function classifyStrategyFingerprint(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  let totalRules = 0;
  for (const group of ir.groups) totalRules += group.rules.length;
  if (totalRules === 0) return null;

  // residue sum is numerically exact for the build-time X2 check.
  const tally = strategyRuleTally(ir);
  const distribution: Record<string, number> = {};
  let recognized = 0;
  let value: string | undefined;
  let dominantShare = 0;
  for (const strategyId of [...tally.keys()].sort()) {
    const share = tally.get(strategyId)! / totalRules;
    distribution[strategyId] = share;
    recognized += share;
    if (share > dominantShare + EPSILON) {
      value = strategyId;
      dominantShare = share;
    }
  }
  const residue = Math.max(0, 1 - recognized);
  if (residue > dominantShare + EPSILON) value = undefined;
  return {
    value,
    distribution,
    confidence: null,
    confidenceClass:
      dominantShare === 0
        ? "undetermined"
        : dominantShare >= CONFIDENT_DOMINANT_SHARE && residue <= CONFIDENT_MAX_RESIDUE
          ? "confident"
          : "mixed",
    provenanceTier: "content-derived",
    evidenceSize: totalRules,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: mapImportStatus(ir.raw.length > 0 ? ImportStatus.CleanWithOpaque : ImportStatus.Clean),
    residue,
    notes: "recognizer covers S-01/S-02 as of strategy-fingerprint v1; other strategies land in residue",
  };
}

// metadata tier for this facet (research D7) — a fingerprint cannot be inferred
export function strategyFingerprintFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no recognizable rule structure (no rules or parse failure); strategy fingerprint undetermined");
}
