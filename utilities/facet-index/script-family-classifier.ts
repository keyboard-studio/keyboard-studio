// Script-family classifier (spec 043 US3, T050) — character-content archetype.
// abugida, abjad, syllabary, logographic} (FR-032). Derived by mapping the
// This is the DURABLE guard for `combining-mark-repertoire` (FR-021): US2's
// guessed family (SC-004).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { deriveScriptContext, undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

let familyByScript: Record<string, string> | undefined;

// [dominant script, its family per data/iso15924-script-family.json]; null without a dominant script.
function scriptAndFamily(ir: KeyboardIR, def: FacetDefinition): [string, string | undefined] | null {
  const script = deriveScriptContext(ir, def).scriptFamily;
  if (script === null) return null;
  familyByScript ??= JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "data/iso15924-script-family.json"), "utf8"),
  ).family as Record<string, string>;
  return [script, familyByScript[script]];
}

export function deriveScriptFamily(ir: KeyboardIR, def: FacetDefinition): string | null {
  return scriptAndFamily(ir, def)?.[1] ?? null;
}

export function classifyScriptFamily(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  const found = scriptAndFamily(ir, def);
  const family = found?.[1];
  if (!found || family === undefined) return null;
  return {
    value: family,
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "content-derived",
    evidenceSize: 1,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: 1,
    notes: `dominant script ${found[0]} → ${family} family`,
  };
}

export function scriptFamilyFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no dominant script or unmapped ISO-15924 code (or parse failure); script family undetermined");
}
