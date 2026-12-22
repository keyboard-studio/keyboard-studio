// Directionality classifier (spec 043 US3, T049) — character-content archetype.
// (FR-031). Derived from the scripts the produced-character set attests: an RTL
import { buildProducedSet, type KeyboardIR } from "@keyboard-studio/contracts";
import { scriptOf } from "./ucd/generated/scriptLookup.js";
import { undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

const RTL_SCRIPTS = (
  "Arab Hebr Syrc Thaa Nkoo Samr Mand Mend Adlm Rohg Yezi Sogd Sogo Phnx Phli Phlp Prti Narb " +
  "Sarb Armi Palm Hatr Elym Chrs Ougr Nbat Mani Lydi Hung"
).split(" ");
const NEUTRAL_SCRIPTS = ["Zyyy", "Zinh", "Zzzz", "Zxxx"];

export function classifyDirectionality(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const scripts = [...buildProducedSet(ir)]
    .flatMap((ch) => (ch ? [scriptOf(ch.codePointAt(0)!)] : []))
    .filter((script) => !NEUTRAL_SCRIPTS.includes(script));
  if (scripts.length === 0) return null;
  const rtl = scripts.filter((script) => RTL_SCRIPTS.includes(script)).length;
  const bidi = rtl > 0 && rtl < scripts.length;
  return {
    value: bidi ? "bidi-aware" : rtl > 0 ? "rtl" : "ltr",
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "content-derived",
    evidenceSize: 1,
    analyzedCoverage: computeAnalyzedCoverage(ir),
    analysisOutcome: ir.raw.length > 0 ? "partially" : "fully",
    consistency: 1,
    notes: bidi ? "produces both RTL and LTR scripts" : `produces ${rtl > 0 ? "RTL" : "LTR"} script(s)`,
  };
}

export function directionalityFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no concretely-scripted output (empty/opaque-only or parse failure); directionality undetermined");
}
