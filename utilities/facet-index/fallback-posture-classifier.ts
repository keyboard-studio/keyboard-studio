// Fallback-posture classifier (spec 041 US1, T014) — rule-structure archetype.
// keys it leaves unruled (FR-015, AS-6)?
// context appears: recorded as **defaulted** in `notes`, not declared (FR-015).
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { assembleMeasurement, neutralContext, undeterminedFallback } from "./measurement.js";
import { eachRule, isKeystrokeRule, ruleKey, ruleContextPrefix } from "./ir-scan.js";
import { physicalKeysForRuleKey } from "./key-map.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const STANDARD_PHYSICAL_KEYS = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ..."BKQUOTE HYPHEN EQUAL LBRKT RBRKT BKSLASH COLON QUOTE COMMA PERIOD SLASH".split(" "),
].map((name) => `K_${name}`);

const MIXED_BELOW = 0.6;

export function classifyFallbackPosture(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const stores = new Map(ir.stores.map((s) => [s.name, s]));
  const isBaselayout = (el: { kind: string }) => el.kind === "baselayout";
  const rules = eachRule(ir);
  const keystrokeRules = rules.filter(({ rule, group }) => isKeystrokeRule(rule, group));
  if (keystrokeRules.length === 0) return null;
  const blocked = new Set(
    keystrokeRules
      .filter(({ rule }) => ruleContextPrefix(rule).every(isBaselayout))
      .flatMap(({ rule }) => physicalKeysForRuleKey(ruleKey(rule), stores)),
  );
  const declared = rules.some(({ rule }) => rule.context.some(isBaselayout));
  const cat = assembleMeasurement({
    sites: STANDARD_PHYSICAL_KEYS.map((vk) => ({
      location: `key:${vk}`,
      value: blocked.has(vk) ? "blocks-comprehensively" : "relies-on",
    })),
    ctx: neutralContext(ir),
    ir,
    notes: `baselayout fallthrough ${declared ? "declared via baselayout()" : "defaulted (packaging default)"}`,
  });
  if (typeof cat.consistency === "number" && cat.consistency < MIXED_BELOW) cat.value = "mixed";
  return cat;
}

export function fallbackPostureFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no keystroke rules; fallback-posture undetermined");
}
