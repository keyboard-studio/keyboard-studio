// Shared per-keyboard owned-rule tally over recognized spec-§7 strategies
// (spec 043 T010 review-fix — extracted from `primary-strategy-classifier.ts`
import type { KeyboardIR } from "@keyboard-studio/contracts";

export const CONFIDENT_DOMINANT_SHARE = 0.8;

export function strategyRuleTally(ir: KeyboardIR): Map<string, number> {
  const tally = new Map<string, number>();
  for (const { strategyId, ownedNodes } of ir.recognizedPatterns) {
    const owned = ownedNodes?.filter((n) => n.kind === "rule").length;
    if (strategyId !== undefined && owned) tally.set(strategyId, (tally.get(strategyId) ?? 0) + owned);
  }
  return tally;
}
