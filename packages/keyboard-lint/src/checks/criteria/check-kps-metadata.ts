// Checks 10.1b / 10.2b / 10.7b / 10.8b / 10.9b — the .kps-metadata twins

import { checkFailed as failed, checkPassed as pass, criteriaFinding as finding, mergeResults, type CheckResult } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);
const verdict = (ok: boolean, evidence: string[], f: Parameters<typeof finding>[0]): CheckResult =>
  ok ? pass(f.code, evidence) : fail(f);

export interface KpsMetadataFacts {
  kpsPath: string;
  fontSelected: string;
  fontsInFiles: boolean;
  languages: readonly string[];
  detailsReadme: string;
  detailsWelcome: string;
  detailsLicense: string;
  followKeyboardVersion: boolean;
  description: string;
}

/** 10.1b — no font is selected in the .kps Keyboards tab although a font */
export function checkKpsFontUnselected(facts: KpsMetadataFacts): CheckResult {
  return verdict(!facts.fontsInFiles || facts.fontSelected !== "",
    !facts.fontsInFiles ? ["No font files in the package."]
      : [`File: ${facts.kpsPath}`, `Font selected: ${facts.fontSelected}`], {
    code: "KM_LINT_KPS_FONT_UNSELECTED", file: facts.kpsPath,
    message: "The .kps includes font files but no font is selected in the Keyboards tab.",
    hint: "Select the package font (OSKFont / DisplayFont) in the .kps Keyboards tab.",
  });
}

/** 10.2b — no language tag is selected in the .kps Keyboards tab. */
export function checkKpsLanguagesUnselected(facts: KpsMetadataFacts): CheckResult {
  return verdict(facts.languages.length > 0,
    [`File: ${facts.kpsPath}`, `Language tags: ${facts.languages.join(", ")}`], {
    code: "KM_LINT_KPS_LANGUAGES_UNSELECTED", file: facts.kpsPath,
    message: "No language tag is selected in the .kps Keyboards tab.",
    hint: "Select at least one BCP47 language tag in the .kps Keyboards tab.",
  });
}

/** 10.7b — readme.htm, welcome.htm, and/or LICENSE.md are not selected */
export function checkKpsDetailsUnselected(facts: KpsMetadataFacts): CheckResult {
  const missing = ([[facts.detailsReadme, "readme.htm (ReadMeFile)"],
    [facts.detailsWelcome, "welcome.htm (WelcomeFile)"],
    [facts.detailsLicense, "LICENSE.md (LicenseFile)"]] as const)
    .filter(([v]) => v === "").map(([, n]) => n);
  return verdict(missing.length === 0, [`File: ${facts.kpsPath}`,
    `Details tab: ReadMeFile=${facts.detailsReadme || "(none)"}, WelcomeFile=${facts.detailsWelcome || "(none)"}, LicenseFile=${facts.detailsLicense || "(none)"}.`], {
    code: "KM_LINT_KPS_DETAILS_UNSELECTED", file: facts.kpsPath,
    message: `Not selected in the .kps Details tab: ${missing.join(", ")}.`,
    hint: "Select readme.htm, welcome.htm, and LICENSE.md in the .kps Details tab.",
  });
}

/** 10.8b — "Follow keyboard version" is not selected in the .kps. */
export function checkKpsFollowVersionUnset(facts: KpsMetadataFacts): CheckResult {
  return verdict(facts.followKeyboardVersion, ["Follow keyboard version is enabled."], {
    code: "KM_LINT_KPS_FOLLOW_VERSION_UNSET", file: facts.kpsPath,
    message: '"Follow keyboard version" is not selected in the .kps Details tab.',
    hint: "Enable Follow keyboard version in the .kps Details tab so the package version tracks the keyboard.",
  });
}

/** 10.9b — the .kps description is empty. */
export function checkKpsDescriptionEmpty(facts: KpsMetadataFacts): CheckResult {
  return verdict(facts.description !== "",
    [`File: ${facts.kpsPath}`, `Description: "${facts.description}"`], {
    code: "KM_LINT_KPS_DESCRIPTION_EMPTY", file: facts.kpsPath,
    message: "The .kps description is empty.", hint: "Fill in the package description in the .kps Info tab.",
  });
}

/** Run all five .kps-metadata checks over one .kps details set. */
export function checkKpsMetadata(facts: KpsMetadataFacts): ReturnType<typeof mergeResults> {
  return mergeResults(checkKpsFontUnselected(facts),
    checkKpsLanguagesUnselected(facts), checkKpsDetailsUnselected(facts),
    checkKpsFollowVersionUnset(facts), checkKpsDescriptionEmpty(facts));
}

/** The five .kps-metadata twin codes, for the assembly's contextMissing. */
export const KPS_METADATA_CODES = ["KM_LINT_KPS_FONT_UNSELECTED",
  "KM_LINT_KPS_LANGUAGES_UNSELECTED", "KM_LINT_KPS_DETAILS_UNSELECTED",
  "KM_LINT_KPS_FOLLOW_VERSION_UNSET", "KM_LINT_KPS_DESCRIPTION_EMPTY"] as const;
