// Caps-handling classifier (spec 041 US1, T011) — rule-structure archetype.
// so its caps-handling is not-applicable (FR-013, AS-4) — recorded as a
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { assembleMeasurement, deriveScriptContext, notApplicableMeasurement, undeterminedFallback } from "./measurement.js";
import { eachRule } from "./ir-scan.js";
import type { AnalyzedSite } from "./measurement.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyCapsHandling(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  const ctx = deriveScriptContext(ir, def);
  if (ctx.casing === "caseless") return notApplicableMeasurement("script is caseless; caps-handling not applicable");
  const sites: AnalyzedSite[] = [];
  for (const { rule, location } of eachRule(ir)) {
    const context = rule.context;
    if (context.some((el) => el.kind === "vkey" && el.modifiers.some((m) => m === "CAPS" || m === "NCAPS"))) {
      sites.push({ location, value: "per-rule-duplication" });
    } else if (context.some((el) => el.kind === "any") && rule.output.some((el) => el.kind === "index")) {
      sites.push({ location, value: "any-index-fold" });
    }
  }
  if (sites.length > 0) return assembleMeasurement({ sites, ctx, ir, mixedValue: "mixed" });
  return assembleMeasurement({
    sites: [{ location: "keyboard", value: "no-caps-rules" }],
    ctx,
    ir,
    dominant: "no-caps-rules",
    notes: "no explicit CAPS/NCAPS or fold rules; relies on automatic case handling",
  });
}

export function capsHandlingFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no rule structure; caps-handling undetermined");
}
