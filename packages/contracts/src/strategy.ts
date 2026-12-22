// spec.md section 7.3: strategy catalog S-01..S-13

export type StrategyId =
  | "S-01"
  | "S-02"
  | "S-03"
  | "S-04"
  | "S-05"
  | "S-06"
  | "S-07"
  | "S-08"
  | "S-09"
  | "S-10"
  | "S-11"
  | "S-12"
  | "S-13";

export const ALL_STRATEGY_IDS: readonly StrategyId[] = [
  "S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07",
  "S-08", "S-09", "S-10", "S-11", "S-12", "S-13",
] as const;

/**
 * §7.2 decision tree rules that can pick the primary strategy: 1-8, "3a" (the A3a=postfix intercept
 * between rules 3 and 4), 11 (`A1=tiny AND A3=strong → S-01`) and 12 (fallback to S-03). Rules 9
 * (`A6=loud` adds S-10) and 10 (`A7=fully-booked` adds S-08) only add secondaries.
 * @see spec.md §7.2
 */
export type PrimaryRuleNumber = 1 | 2 | 3 | "3a" | 4 | 5 | 6 | 7 | 8 | 11 | 12;

/** Output of the strategy selector, see spec.md section 7.2 decision tree. */
export interface StrategyRecommendation {
  primary: StrategyId;
  /**
   * No duplicates, in first-appearance order: (1) the primary's "combines well with" entries of
   * the §7.2 per-rule table, (2) the S-11 wrapper if A5=two-orthography and rule 4 was not primary,
   * (3) S-10 from rule 9 if A6=loud, (4) S-08 from rule 10 if A7=fully booked.
   */
  secondaries: StrategyId[];
  /** The §7.2 rule that picked the primary; never 9 or 10. */
  triggeredRule: PrimaryRuleNumber;
}
