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
  "S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07", "S-08", "S-09", "S-10", "S-11", "S-12", "S-13",
] as const;

export type PrimaryRuleNumber = 1 | 2 | 3 | "3a" | 4 | 5 | 6 | 7 | 8 | 11 | 12;

export interface StrategyRecommendation {
  primary: StrategyId;
  secondaries: StrategyId[];
  triggeredRule: PrimaryRuleNumber;
}
