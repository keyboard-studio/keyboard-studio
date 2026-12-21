// Check 8.7 — KM_LINT_KPS_FONT_MISSING (spec 084). Required families
// (.kvks/touch fonts) must match a BUNDLED family (assembly name tables);
// family-name matching is the only honest test. Case/trim-insensitive;
// style suffixes NOT stripped.

import type { KvksIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import { checkPassed, failOne, type CheckResult } from "./_shared.js";

const normalizeFamily = (name: string): string => name.trim().toLowerCase();
const squash = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// Industry/system families, squashed. 8.7: need not bundle; 8.12: must not ship.
export const INDUSTRY_FONTS: ReadonlySet<string> = new Set(
  ["Arial", "Arial MT", "Times", "Times New Roman", "Tahoma", "Verdana", "Helvetica",
    "Courier New", "Georgia", "Calibri", "Comic Sans MS"].map(squash),
);

export function isIndustryFont(name: string): boolean {
  return INDUSTRY_FONTS.has(squash(name));
}

export function requiredFontFamilies(input: { kvks?: KvksIR; touchLayout?: TouchLayoutIR }): string[] {
  const byNorm = new Map<string, string>();
  const add = (name: string | undefined): void => {
    // Industry fonts are OS-supplied and must not be bundled (8.12), so
    // 8.7 never requires them in the package.
    if (name === undefined || name.trim() === "" || isIndustryFont(name)) return;
    const norm = normalizeFamily(name);
    if (!byNorm.has(norm)) byNorm.set(norm, name.trim());
  };
  add(input.kvks?.fontFamily);
  for (const platform of input.touchLayout?.platforms ?? []) add(platform.font);
  return [...byNorm.values()];
}

/** 8.7 */
export function checkKpsFontMissing(input: {
  kvks?: KvksIR;
  touchLayout?: TouchLayoutIR;
  bundledFamilies: readonly string[];
  keyboardId: string;
}): CheckResult {
  const required = requiredFontFamilies(input);
  if (required.length === 0)
    return checkPassed("KM_LINT_KPS_FONT_MISSING", [
      "No font families required (no .kvks or touch layout font).",
    ]);
  const bundled = new Set(input.bundledFamilies.map(normalizeFamily));
  const missing = required.filter((f) => !bundled.has(normalizeFamily(f)));
  if (missing.length === 0)
    return checkPassed("KM_LINT_KPS_FONT_MISSING", [
      `Required: ${required.join(", ")} — all bundled in the package.`,
    ]);
  return failOne({ code: "KM_LINT_KPS_FONT_MISSING",
    file: `source/${input.keyboardId}.kps`,
    message: `No font bundled in the package matches the font family the keyboard uses: ${missing.join(", ")}.`,
    hint: "Include a font of each used family in the .kps <Files> (and the package), " +
      "or change the keyboard to a bundled family.",
  });
}
