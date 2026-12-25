// Strategy-fingerprint classifier (spec 037 US2, T018/T019) — rule-structure
// archetype. Fingerprints a keyboard by the spec-§7 input-method strategies its
// rules realize, as a prevalence distribution over recognized `StrategyId`s,
// plus a DISTINCT unrecognized-`residue` share.
//
// Two independent axes, deliberately not conflated (data-model Entity 3b):
//   - `analyzedCoverage` = parse-opacity: how much of the source the codec could
//     model at all (`1 - opaqueShare`) — the SAME definition the script facet
//     uses (via `computeAnalyzedCoverage`), so it means the same thing across
//     classifiers.
//   - `residue` = recognizer-gap: of the rules the parser DID model, the share
//     matching no recognized strategy (`1 - recognizedRatio`). A fully-parsed
//     keyboard using an unrecognized strategy has `analyzedCoverage ~ 1` and a
//     high `residue`.
//
// `residue` is a first-class field, never a distribution key (037 FR-012): the
// facet never presents partial recognition as full coverage. As of classifier
// v1 the recognizer covers S-01 (simple swap) and S-02 (deadkey single-tap);
// everything else lands in `residue`.
//
// Stability (FR-013): the fingerprint is a function of the PARSED rule
// structure, so comment/whitespace-only edits to a `.kmn` leave it unchanged.

import { ImportStatus, type KeyboardIR } from "@keyboard-studio/contracts";
import { mapImportStatus, computeAnalyzedCoverage } from "./outcome.js";
import { undeterminedFallback } from "./measurement.js";
import { CONFIDENT_DOMINANT_SHARE, strategyRuleTally } from "./strategy-tally.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

/** Residue at or above this share means recognition is too partial to call a dominant strategy `confident`. */
const CONFIDENT_MAX_RESIDUE = 0.2;
/** Float tolerance so a distribution that sums to a hair over 1 does not trip the sum invariant. */
const EPSILON = 1e-9;

/**
 * Content-derived strategy fingerprint, or `null` when there is nothing to
 * fingerprint (no rules at all) — the caller falls through to
 * `strategyFingerprintFallback`. Never divides by zero. `confidenceClass` is
 * `confident` when a single strategy holds >=80% of the rules and residue is low
 * (<=20%); `undetermined` when nothing was recognized; `mixed` otherwise
 * (strategies split, or recognition too partial). The dominant strategy is the
 * highest share (lexicographic tie-break for determinism), omitted when residue
 * dominates or nothing was recognized.
 */
export function classifyStrategyFingerprint(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  let totalRules = 0;
  for (const group of ir.groups) totalRules += group.rules.length;
  if (totalRules === 0) return null;

  // Precondition: `ir.recognizedPatterns` is already populated. The build runs
  // `recognizePatterns` ONCE, centrally, in `buildKeyboardRecord` before the
  // classifier loop (build-index.ts) — recognizing there keeps the shared IR's
  // mutation explicit and out of any classifier's body, and avoids recomputing
  // recognition across the full corpus on every build. We re-derive the
  // recognized share from the owned-rule tally below so the distribution +
  // residue sum is numerically exact for the build-time X2 check.
  //
  // Per-strategy owned-rule tally (shared with primary-strategy — see
  // strategy-tally.ts). Each recognized rule is owned by exactly one pattern
  // (ownership-consistency invariant), so summing never double-counts a rule.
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
  // residue = recognizer-gap. Derived from the same tally so distribution + residue == 1 exactly.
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

/**
 * Fallback for the strategy fingerprint: reached only when there is no rule
 * population to analyze (zero rules) or `parse()` threw. There is no declared-
 * metadata tier for this facet (research D7) — a fingerprint cannot be inferred
 * from package metadata — so the fallback is an honest "undetermined": value
 * omitted (no out-of-limits sentinel — see strategy-fingerprint.yaml), no
 * fabricated distribution or residue, and `analysisOutcome: 'fallback-only'`.
 */
export function strategyFingerprintFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no recognizable rule structure (no rules or parse failure); strategy fingerprint undetermined");
}
