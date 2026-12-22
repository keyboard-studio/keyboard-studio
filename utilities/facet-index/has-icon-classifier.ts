import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyHasIcon(ir: KeyboardIR, def: FacetDefinition, kb: ScannedKeyboard): Categorization | null {
  void def;
  const pkg = readKpsPackage(kb);
  const signals = [
    ...(ir.stores.some((s) => s.isSystem && s.name === "BITMAP" && s.items.length > 0) ? ["&BITMAP header store"] : []),
    ...(pkg.hasIcon ? ["bundled .ico"] : []),
  ];
  return {
    value: signals.length > 0 ? "present" : "absent",
    confidence: null,
    confidenceClass: "confident",
    provenanceTier: "declared-metadata",
    evidenceSize: 1,
    analyzedCoverage: 1,
    analysisOutcome: "fully",
    notes:
      signals.length > 0
        ? `declares an icon via ${signals.join(" + ")}`
        : pkg.present
          ? "no &BITMAP store and no bundled .ico; absent"
          : "no &BITMAP store in the .kmn; no readable .kps to check for a bundled icon; absent",
  };
}

export function hasIconFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const { present, hasIcon } = readKpsPackage(kb);
  return {
    value: hasIcon ? "present" : "absent",
    confidence: null,
    confidenceClass: present ? "confident" : "undetermined",
    provenanceTier: present ? "declared-metadata" : "default-fallback",
    evidenceSize: 1,
    analyzedCoverage: 1,
    analysisOutcome: present ? "fully" : "fallback-only",
    notes: hasIcon
      ? "no parsed .kmn to check for a &BITMAP store; .kps bundles a .ico icon"
      : present
        ? "no parsed .kmn to check for a &BITMAP store; .kps bundles no .ico; absent"
        : "no parsed .kmn and no readable .kps; icon presence undetermined, defaulted to absent",
  };
}
