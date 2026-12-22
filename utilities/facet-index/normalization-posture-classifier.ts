// Normalization-posture classifier (spec 041 US1, T016) — rule-structure.
// abugida/abjad and every other family it is recorded `notApplicable` (FR-014,
// consistency/exception data, not a distinct value (FR-014).
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { assembleMeasurement, deriveScriptContext, notApplicableMeasurement, undeterminedFallback } from "./measurement.js";
import { eachRule } from "./ir-scan.js";
import type { AnalyzedSite } from "./measurement.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyNormalizationPosture(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  const ctx = deriveScriptContext(ir, def);
  if (!["Latn", "Cyrl", "Grek"].includes(ctx.scriptFamily!)) {
    return notApplicableMeasurement(
      `script family ${ctx.scriptFamily ?? "undetermined"} has no NFC/NFD distinction; normalization not applicable`,
    );
  }
  const sites: AnalyzedSite[] = [];
  for (const { rule, location } of eachRule(ir)) {
    const literal = rule.output.map((el) => (el.kind === "char" ? el.value : "")).join("");
    const nfc = literal.normalize("NFC");
    const nfd = literal.normalize("NFD");
    // Only output whose two normal forms differ, and which is spelled in one of them, is evidence.
    if (nfc === nfd) continue;
    if (literal === nfd) sites.push({ location, value: "nfd", observed: literal.replace(/\P{M}/gu, "") });
    else if (literal === nfc) sites.push({ location, value: "nfc" });
  }
  if (sites.length === 0) {
    return undeterminedFallback("Latin/Cyrillic/Greek keyboard with no accented output; normalization undetermined");
  }
  return assembleMeasurement({ sites, ctx, ir, mixedValue: "mixed" });
}

export function normalizationPostureFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no rule structure; normalization posture undetermined");
}
