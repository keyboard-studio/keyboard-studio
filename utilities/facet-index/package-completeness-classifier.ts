// Package-completeness classifier (spec 043 US3, T052) — declared-metadata
// {osk, help, predictive, icon} (FR-034): an on-screen-keyboard artifact (`.kvks`
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyPackageCompleteness(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

export function packageCompletenessFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const pkg = readKpsPackage(kb);
  const components = [
    ...(pkg.hasWelcome ? ["help"] : []),
    ...(pkg.hasIcon ? ["icon"] : []),
    ...(pkg.hasOsk ? ["osk"] : []),
    ...(pkg.hasModel ? ["predictive"] : []),
  ];
  return {
    value: components,
    confidence: null,
    confidenceClass: pkg.present ? "confident" : "undetermined",
    provenanceTier: pkg.present ? "declared-metadata" : "default-fallback",
    evidenceSize: components.length,
    analyzedCoverage: 1,
    analysisOutcome: pkg.present ? "fully" : "fallback-only",
    notes: pkg.present
      ? `package ships: ${components.join(", ") || "none of osk/help/predictive/icon"}`
      : "no readable .kps; package completeness undetermined",
  };
}
