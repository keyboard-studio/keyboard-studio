import type { PlacementCandidate } from "./placementMap";
import type { StrategyId } from "./strategy";

/**
 * The spec §7.3 strategy card of a candidate: deadkey / store-index is S-02, direct with RALT is
 * S-08 (RALT-layer extension), direct without is S-01 (key substitution). "opaque" has no card yet
 * (see placementMap.ts §7.6) and falls back to S-01, which callers should treat as advisory.
 * @see spec.md §7.3 (S-01, S-02, S-08 strategy cards)
 */
export function strategyForCandidate(candidate: PlacementCandidate): StrategyId {
  const { mechanism, modifiers } = candidate;
  if (mechanism === "deadkey" || mechanism === "store-index") return "S-02";
  return mechanism === "direct" && modifiers.includes("RALT") ? "S-08" : "S-01";
}
