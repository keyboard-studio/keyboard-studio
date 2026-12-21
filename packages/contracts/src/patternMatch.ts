import type { StrategyId } from "./strategy";
import type { Pattern } from "./pattern";
import { defined } from "./utils/defined";

export type PatternMatchReason = "primary-strategy" | "secondary-strategy" | "appliesTo-match" | "user-expanded";

export interface PatternMatch {
  patternId: string;
  strategyId?: StrategyId;
  rank: number;
  reason: PatternMatchReason;
  score?: number;
}

export function toPatternMatch(p: Pattern, rank: number, reason: PatternMatchReason): PatternMatch {
  return { patternId: p.id, rank, reason, ...defined({ strategyId: p.strategyId }) };
}
