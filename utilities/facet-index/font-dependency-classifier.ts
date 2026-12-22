// Font-dependency classifier (spec 043 US1, T013) — declared-metadata archetype.
//
// Value ∈ `{self-contained, system-font-reliant}` (FR-013, data-model):
//
//   system-font-reliant  iff the `.kps` bundles a `.ttf`/`.otf` AND the keyboard
//                        wires that font into rendering (a `.kps`
//                        <OSKFont>/<DisplayFont> reference)
//   self-contained       otherwise
//
// A base that bundles AND wires a specific font is signaling its script does not
// render on default system fonts — it is reliant on that bundled font being
// present to display correctly. This corroborates `orth.display-difficulty`
// (a poorly-system-supported script bundles its own font). A base needing no
// bundled font is `self-contained`. The mapping (condition → value) is the
// data-model's; only the condition is measured here.
//
// The wiring signal is `<OSKFont>`/`<DisplayFont>` in the `.kps` — the only
// declaration that actually names a font. The `.kmn` header stores
// `&VISUALKEYBOARD`/`&LAYOUTFILE` are NOT used: they name the `.kvks`/touch-
// layout file, not a font, and are present on nearly every keyboard shipping an
// OSK, so treating them as font-wiring evidence yielded false-positive
// `system-font-reliant` reads. (Correlating the linked `.kvks`'s
// `<encoding fontname>` against the bundled fonts would raise recall; left to a
// follow-up.)
//
// No content-derived tier is claimed: the deciding signal (a bundled font file
// plus a `.kps` font reference) is package metadata, so `classifyFontDependency`
// returns null and the build routes every base through `fontDependencyFallback`.

import type { KeyboardIR } from "@keyboard-studio/contracts";
import { readKpsPackage } from "./kps-reader.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

/**
 * Content tier is intentionally empty — the deciding signal is a bundled package
 * file, not rule IR. Always returns null so the build routes to the fallback.
 */
export function classifyFontDependency(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void ir;
  void def;
  return null;
}

/**
 * Font-dependency categorization. Always returns a valid record (never null /
 * never throws): the worst case (no readable `.kps`) is `self-contained` at the
 * `default-fallback` tier — the conservative default when no bundled font is
 * known, recorded so the defaulting is auditable.
 */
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
