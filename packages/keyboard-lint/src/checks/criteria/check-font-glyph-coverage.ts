// Check 18.13 — KM_LINT_FONT_GLYPH_COVERAGE (#2593). Coverage arrives
// pre-parsed (assembly reads font binaries). No packaged font passes;
// unreadable cmap never blamed; named-but-unpackaged is 8.7's. Shaping
// out of scope (R1): a mark IN the cmap counts covered.

import {
  auditFontGlyphCoverage,
  formatCodepoint,
  producedCodepoints,
  type FontCoverage,
  type KeyboardIR,
} from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, criteriaFinding, type CheckResult } from "./_shared.js";

const MAX_LISTED = 10;

function describeMissing(missing: readonly number[]): string {
  const shown = missing.slice(0, MAX_LISTED).map((cp) => `${formatCodepoint(cp)} "${String.fromCodePoint(cp)}"`);
  const rest = missing.length - shown.length;
  return rest > 0 ? `${shown.join(", ")}, and ${rest} more` : shown.join(", ");
}

export interface FontGlyphCoverageInput {
  ir: KeyboardIR;
  coverage: readonly FontCoverage[];
  kmnPath: string;
}

/** 18.13 */
export function checkFontGlyphCoverage(input: FontGlyphCoverageInput): CheckResult {
  // Literal here (not a named constant) so the criteria-catalog scanner
  // sees this check as a lint producer, like every other check.
  const code = "KM_LINT_FONT_GLYPH_COVERAGE";
  // Same guard as 18.6: raw fragments hide output static analysis cannot
  // see, so a coverage verdict would be dishonest.
  if (input.ir.raw.length > 0)
    return checkPassed(code, [
      "Skipped: the keyboard has raw fragments whose output cannot be analysed statically.",
    ]);
  if (input.coverage.length === 0) return checkPassed(code, ["No packaged font in the VFS to check."]);
  const gaps = auditFontGlyphCoverage(producedCodepoints(input.ir), input.coverage);
  if (gaps.length === 0)
    return checkPassed(code, [
      `Every character the keyboard types has a glyph in ${input.coverage.map((f) => f.ref).join(", ")}.`,
    ]);
  return checkFailed(
    code,
    gaps.map((gap) =>
      criteriaFinding({
        code: "KM_LINT_FONT_GLYPH_COVERAGE",
        file: input.kmnPath,
        message: `Packaged font "${gap.fontRef}" has no glyph for ${gap.missing.length} ` +
          `character(s) the keyboard types: ${describeMissing(gap.missing)}.`,
        hint: `Use a font that covers ${describeMissing(gap.missing)} (or extend "${gap.fontRef}"), ` +
          `or remove those characters from the keyboard's output. A missing glyph shows ` +
          `as a box on the OSK and touch keys.`,
      }),
    ),
  );
}
