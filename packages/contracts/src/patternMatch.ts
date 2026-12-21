// spec.md section 8 phase C: gallery surfacing
import type { StrategyId } from "./strategy";
import type { Pattern } from "./pattern";

export type PatternMatchReason =
  | "primary-strategy"
  | "secondary-strategy"
  | "appliesTo-match"
  | "user-expanded";

export interface PatternMatch {
  patternId: string;
  /** Absent until the strategy selector resolves the match. */
  strategyId?: StrategyId;
  /** 1 = top of gallery. */
  rank: number;
  reason: PatternMatchReason;
  /** Higher = better fit. */
  score?: number;
}

export function toPatternMatch(p: Pattern, rank: number, reason: PatternMatchReason): PatternMatch {
  const match: PatternMatch = { patternId: p.id, rank, reason };
  if (p.strategyId !== undefined) match.strategyId = p.strategyId;
  return match;
}
