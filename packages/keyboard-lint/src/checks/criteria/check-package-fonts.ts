// Checks 8.12 / 9.6 — fonts in the package (spec 084 Batch 1).

import { isIndustryFont } from "./check-kps-fonts.js";
import { baseNameLower, checkFailed as failed, checkPassed as pass, type CheckResult, criteriaFinding as finding } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);

const fileFontName = (path: string): string =>
  baseNameLower(path).replace(/\.(ttf|otf|woff2?|ttc)$/i, "").replace(/[^a-z0-9]/g, "");

export interface IndustryFontInput {
  kpsFileNames: readonly string[];
  kpsFontRefs: readonly string[];
  kpsPath: string;
}

/** 8.12 — any industry font among the package's font names/families → finding. */
export function checkIndustryFonts(input: IndustryFontInput): CheckResult {
  const code = "KM_LINT_KPS_INDUSTRY_FONT";
  const candidates = [
    ...input.kpsFileNames.map((name) => ({ name: fileFontName(name), via: `file "${name}"` })),
    ...input.kpsFontRefs.map((ref) => ({ name: fileFontName(ref), via: `font reference "${ref}"` })),
  ];
  const offenders = candidates.filter((c) => isIndustryFont(c.name));
  if (offenders.length === 0) {
    if (candidates.length === 0)
      return pass(code, ["No font names or families to check."]);
    return pass(code, [`Checked ${candidates.length} font name(s): none are industry fonts.`]);
  }
  return fail({
    code: "KM_LINT_KPS_INDUSTRY_FONT", file: input.kpsPath,
    message: `The package uses industry font(s): ${offenders.map((o) => o.via).join(", ")}.`,
    hint: "Replace industry fonts (Arial, Times, Tahoma, …) with an openly licensed font bundled for this keyboard.",
  });
}

/** 9.6 — any .woff/.woff2 in the VFS inventory or the .kps file list → finding. */
export function checkWoffInPackage(filePaths: readonly string[], kpsFileNames: readonly string[], kpsPath: string,
): CheckResult {
  const code = "KM_LINT_WOFF_FONT_IN_PACKAGE";
  const scanned = [...filePaths, ...kpsFileNames];
  const offenders = scanned.filter((p) => /\.woff2?$/i.test(p.trim()));
  if (offenders.length === 0)
    return pass(code, [`Checked ${scanned.length} file(s): no .woff/.woff2.`]);
  return fail({
    code: "KM_LINT_WOFF_FONT_IN_PACKAGE", file: kpsPath,
    message: `The package contains web font(s): ${[...new Set(offenders)].join(", ")}.`,
    hint: "Remove .woff/.woff2 files from the package; ship the font as .ttf or .otf instead.",
  });
}
