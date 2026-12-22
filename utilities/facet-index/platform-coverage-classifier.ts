// Platform-coverage classifier (spec 043 US1, T012) — declared-metadata archetype.
// `bambara.kps` — research Decision 4). File-type → modality (FR-012, verbatim):
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import { findTouchLayoutSource } from "./touch-layout.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyPlatformCoverage(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

export function platformCoverageFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const { present, fileExtensions: exts } = readKpsPackage(kb);
  const value = [
    ...(exts.has(".kmx") || exts.has(".kmn") ? ["desktop"] : []),
    ...(exts.has(".keyman-touch-layout") || findTouchLayoutSource(kb) !== null ? ["touch"] : []),
    ...(exts.has(".js") ? ["web"] : []),
  ];
  const hasSignal = present && exts.size > 0;
  return {
    value,
    confidence: null,
    confidenceClass: hasSignal && value.length > 0 ? "confident" : "undetermined",
    provenanceTier: hasSignal ? "declared-metadata" : "default-fallback",
    evidenceSize: value.length,
    analyzedCoverage: 1,
    analysisOutcome: hasSignal ? "fully" : "fallback-only",
    notes: hasSignal
      ? `modality inferred from bundled file types: [${[...exts].sort().join(" ")}]`
      : "no readable .kps <Files>; platform coverage undetermined",
  };
}
