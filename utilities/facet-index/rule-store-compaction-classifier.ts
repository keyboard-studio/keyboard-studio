// Rule/store-compaction classifier (spec 041 US1, T018) — rule-structure.
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { assembleMeasurement, neutralContext, undeterminedFallback } from "./measurement.js";
import { eachRule } from "./ir-scan.js";
import type { AnalyzedSite } from "./measurement.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyRuleStoreCompaction(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const sites: AnalyzedSite[] = [];
  for (const { rule, location } of eachRule(ir)) {
    const outputKinds = rule.output.map((el) => el.kind);
    if (rule.context.some((el) => el.kind === "any") || outputKinds.includes("index") || outputKinds.includes("outs")) {
      sites.push({ location, value: "consolidated-stores" });
    } else if (outputKinds.includes("char")) {
      sites.push({ location, value: "inline-rules" });
    }
  }
  if (sites.length === 0) return null;
  return assembleMeasurement({ sites, ctx: neutralContext(ir), ir, mixedValue: "mixed" });
}

export function ruleStoreCompactionFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no output-bearing rule structure; rule-store-compaction undetermined");
}
