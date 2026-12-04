/**
 * buildProducerRuleIndex — the candidate-rule counterpart of
 * `buildProducerIndex`'s counts: "which rules could produce this character?".
 *
 * A rule is filed under (NFC) every char item of a store its index()/outs()
 * output reads, and, when its whole output is literal chars, under that run as
 * a whole. It is a superset of the real producers: a caller applies its own
 * matching to each candidate. `skipRule` drops rules the caller never counts
 * as producers (e.g. deadkey triggers, touch-only keys). A store name that
 * occurs twice resolves to the LAST store of that name, as the callers'
 * `new Map(ir.stores.map(...))` did.
 */

import type { IRRule, KeyboardIR } from "@keyboard-studio/contracts";

export function buildProducerRuleIndex(
  source: KeyboardIR,
  skipRule?: (rule: IRRule) => boolean,
): ReadonlyMap<string, readonly IRRule[]> {
  const storeMap = new Map(source.stores.map((s) => [s.name, s]));
  const index = new Map<string, IRRule[]>();
  for (const group of source.groups) {
    for (const rule of group.rules) {
      if (skipRule?.(rule) === true) continue;
      const keys = new Set<string>();
      for (const el of rule.output) {
        if ((el.kind !== "index" && el.kind !== "outs") || el.storeRef === undefined) continue;
        for (const item of storeMap.get(el.storeRef)?.items ?? []) {
          if (item.kind === "char") keys.add(item.value.normalize("NFC"));
        }
      }
      if (rule.output.length > 0 && rule.output.every((el) => el.kind === "char")) {
        keys.add(rule.output.map((el) => (el.kind === "char" ? el.value : "")).join("").normalize("NFC"));
      }
      for (const key of keys) {
        const list = index.get(key);
        if (list === undefined) index.set(key, [rule]);
        else list.push(rule);
      }
    }
  }
  return index;
}
