import type { PlacementCandidate } from "./placementMap";
import type { StrategyId } from "./strategy";

/**
 * The spec §7.3 strategy card of a candidate: deadkey / store-index is S-02, direct with RALT is
 * S-08 (RALT-layer extension), direct without is S-01 (key substitution). "opaque" has no card yet
 * (see placementMap.ts §7.6) and falls back to S-01, which callers should treat as advisory.
 *
 * - S-02 deadkey: the character is reached via a trigger key + base letter sequence.
 * - S-08 RALT-layer extension: the character lives on RALT+key, the base key untouched.
 * - S-01 key substitution: the character remaps a free key directly.
 *
 * "opaque" is a forward-compatibility seam not yet wired to a strategy.
 * @see spec.md §7.3 (S-01, S-02, S-08 strategy cards)
 */
export function strategyForCandidate(candidate: PlacementCandidate): StrategyId {
  const { mechanism, modifiers } = candidate;
  if (mechanism === "deadkey" || mechanism === "store-index") return "S-02";
  return mechanism === "direct" && modifiers.includes("RALT") ? "S-08" : "S-01";
}
