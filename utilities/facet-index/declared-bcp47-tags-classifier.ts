// Declared-BCP47-tags classifier (spec 043 US3, T051) — declared-metadata
// the mismatch is surfaced as an exception in `notes` (a corpus smell) — FR-033.
import { scriptSubtagOf, type KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import { deriveScriptContext, undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

function tagsCategorization(
  tags: string[],
  mismatches: string[],
  analyzedCoverage: number,
  analysisOutcome: Categorization["analysisOutcome"],
): Categorization {
  return {
    value: tags,
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "declared-metadata",
    evidenceSize: tags.length,
    analyzedCoverage,
    analysisOutcome,
    notes: mismatches.length > 0 ? `claim-vs-actual mismatch: ${mismatches.join(", ")}` : `${tags.length} declared BCP47 tag(s)`,
  };
}

const declaredTags = (kb: ScannedKeyboard): string[] => [...new Set(readKpsPackage(kb).languageTags)].sort();

export function classifyDeclaredBcp47Tags(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  const tags = declaredTags(kb);
  if (tags.length === 0) return null;
  const dominant = deriveScriptContext(ir, def).scriptFamily;
  const claimed = new Set(tags.flatMap((tag) => scriptSubtagOf(tag) || []));
  const mismatches =
    dominant === null
      ? ["tags declared but no concrete script produced"]
      : [...claimed].filter((script) => script !== dominant).map((script) => `${script}≠${dominant}`);
  return tagsCategorization(tags, mismatches, computeAnalyzedCoverage(ir), ir.raw.length > 0 ? "partially" : "fully");
}

export function declaredBcp47TagsFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const tags = declaredTags(kb);
  if (tags.length === 0) return undeterminedFallback("no declared BCP47 tags in the .kps; declared-tags undetermined");
  return tagsCategorization(tags, [], 1, "fully");
}
