// Declared-BCP47-tags classifier (spec 043 US3, T051) — declared-metadata
// archetype with a content-derived cross-check.
//
// The set of BCP47 language tags the base's `.kps` declares (`<Languages>`), plus
// a claim-vs-actual cross-check: when a declared tag carries an explicit script
// subtag (e.g. `hi-Deva`) that disagrees with the base's dominant produced
// script, or the `.kps` declares tags while the base produces no concrete script,
// the mismatch is surfaced as an exception in `notes` (a corpus smell) — FR-033.
// Feeds `source.declared-bcp47-tags`.
//
// The value (the declared tag set) is `declared-metadata`; the cross-check reads
// the produced set (content) only to flag mismatches, never to change the value.
import { scriptSubtagOf, type KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import { deriveScriptContext, undeterminedFallback } from "./measurement.js";
import { computeAnalyzedCoverage } from "./outcome.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

// Build the declared-tags categorization from the tag list and the already
// computed claim-vs-actual `mismatches` (an explicit script subtag disagreeing
// with the dominant produced script, or tags declared with no produced script at
// all). The content path supplies mismatches; the no-IR fallback passes none —
// it surfaces the tags without flagging a mismatch it cannot substantiate.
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

// Content path: declared tags cross-checked against the produced dominant script.
// Returns null when no tag is declared so the caller falls through to the
// fallback. Never throws.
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

// Fallback: no primary `.kmn` to cross-check against, or `parse()` threw. Still
// surfaces the declared tags (declared-metadata) when the `.kps` has any; only a
// base with no declared tag at all reads `undetermined`. No IR to cross-check, so
// no mismatch flag.
export function declaredBcp47TagsFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const tags = declaredTags(kb);
  if (tags.length === 0) return undeterminedFallback("no declared BCP47 tags in the .kps; declared-tags undetermined");
  return tagsCategorization(tags, [], 1, "fully");
}
