import type { StrategyId } from "./strategy";
import type { Pattern } from "./pattern";

export type PatternMatchReason =
  | "primary-strategy"
  | "secondary-strategy"
  | "appliesTo-match"
  | "user-expanded";

export interface PatternMatch {
  patternId: string;
  strategyId?: StrategyId;
  rank: number;
  reason: PatternMatchReason;
  score?: number;
}

export function toPatternMatch(
  p: Pattern,
  rank: number,
  reason: PatternMatchReason,
): PatternMatch {
  return { patternId: p.id, rank, reason, ...(p.strategyId !== undefined ? { strategyId: p.strategyId } : {}) };
}
