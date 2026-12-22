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
  /** Set once the strategy selector resolves a match; absent during pre-resolution candidate enumeration. */
  strategyId?: StrategyId;
  /** 1 = top of gallery; ascending. */
  rank: number;
  reason: PatternMatchReason;
  /** Higher = better fit. */
  score?: number;
}

/**
 * Build a PatternMatch from a Pattern, rank, and reason. Shared by the engine's filterFor.ts and
 * the browser's browserPatternLibrary.ts to avoid duplicating the struct-build. `p.strategyId` is
 * forwarded when set, else the field is omitted (exactOptionalPropertyTypes safe).
 */
export function toPatternMatch(p: Pattern, rank: number, reason: PatternMatchReason): PatternMatch {
  const match: PatternMatch = { patternId: p.id, rank, reason };
  if (p.strategyId !== undefined) match.strategyId = p.strategyId;
  return match;
}
