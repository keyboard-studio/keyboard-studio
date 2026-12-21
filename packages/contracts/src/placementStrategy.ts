import type { PlacementCandidate } from "./placementMap";
import type { StrategyId } from "./strategy";

export function strategyForCandidate(candidate: PlacementCandidate): StrategyId {
  return candidate.mechanism === "direct" && candidate.modifiers.includes("RALT") ? "S-08" : "S-01";
}
