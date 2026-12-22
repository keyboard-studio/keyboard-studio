// Font-dependency classifier (spec 043 US1, T013) — declared-metadata archetype.
// Value ∈ `{self-contained, system-font-reliant}` (FR-013, data-model):
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyFontDependency(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

export function fontDependencyFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const { present, fontFiles, oskFonts, fileExtensions } = readKpsPackage(kb);
  const bundlesFont = fontFiles.length > 0 || fileExtensions.has(".ttf") || fileExtensions.has(".otf");
  const reliant = bundlesFont && oskFonts.length > 0;
  return {
    value: reliant ? "system-font-reliant" : "self-contained",
    confidence: null,
    confidenceClass: present ? "confident" : "undetermined",
    provenanceTier: present ? "declared-metadata" : "default-fallback",
    evidenceSize: 1,
    analyzedCoverage: 1,
    analysisOutcome: present ? "fully" : "fallback-only",
    notes: reliant
      ? `bundles a font (${fontFiles.join(", ") || ".ttf/.otf in <Files>"}) wired via <OSKFont>/<DisplayFont>`
      : bundlesFont
        ? "bundles a font but does not wire it into rendering; treated as self-contained"
        : present
          ? "no bundled font; self-contained (renders with system fonts)"
          : "no readable .kps; defaulted to self-contained",
  };
}
