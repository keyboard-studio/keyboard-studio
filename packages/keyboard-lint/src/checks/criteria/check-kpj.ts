// Checks 1.10b / 2.7 — .kpj format version pinned to current (spec 084,
// 2026-10-14 ruling; catalog's 10.0 was a data defect, corpus is 2.0).
// Absent .kpj never reaches here (contextMissing); present without
// <Version> is outdated for 1.10b, un-bumped for 2.7.

import { checkPassed, failOne, type CheckResult } from "./_shared.js";

export const KPJ_CURRENT_FORMAT_VERSION = "2.0";

const OPTIONS_BLOCK = /<Options\s*>([\s\S]*?)<\/Options\s*>/i;
const VERSION_ELEMENT = /<Version\s*>\s*([^<]*?)\s*<\/Version\s*>/i;

// `<Version>` in `<Options>`, else document-level (`<FileVersion>` never matches).
export function parseKpjFormatVersion(kpjText: string): string | undefined {
  const scope = OPTIONS_BLOCK.exec(kpjText)?.[1] ?? kpjText;
  const version = (VERSION_ELEMENT.exec(scope)?.[1] ?? "").trim();
  return version === "" ? undefined : version;
}

// Numeric dot-compare ("2" == "2.0"); non-numeric -> raw string compare.
export function compareKpjVersions(a: string, b: string): number {
  const numeric = (v: string): number[] | undefined => {
    const parts = v.split(".");
    return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : undefined;
  };
  const na = numeric(a);
  const nb = numeric(b);
  if (na === undefined || nb === undefined) return a === b ? 0 : a < b ? -1 : 1;
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const diff = (na[i] ?? 0) - (nb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface KpjFacts {
  kpjText?: string;
  kpjPath?: string;
}

// Null = no .kpj text/path supplied.
function versionOf(facts: KpjFacts): string | undefined | null {
  return facts.kpjText === undefined || facts.kpjPath === undefined
    ? null
    : parseKpjFormatVersion(facts.kpjText);
}

/** 1.10b */
export function checkKpjFormatOutdated(facts: KpjFacts): CheckResult {
  const version = versionOf(facts);
  if (version === null)
    return checkPassed("KM_LINT_KPJ_FORMAT_OUTDATED", ["No .kpj text supplied to check."]);
  if (version !== undefined && compareKpjVersions(version, KPJ_CURRENT_FORMAT_VERSION) >= 0)
    return checkPassed("KM_LINT_KPJ_FORMAT_OUTDATED", [
      `Format version "${version}" (current: ${KPJ_CURRENT_FORMAT_VERSION}).`,
    ]);
  return failOne({ code: "KM_LINT_KPJ_FORMAT_OUTDATED",
    file: facts.kpjPath!,
    message:
      version === undefined
        ? "The .kpj project file carries no <Options><Version> element — it predates the versioned project-file format."
        : `The .kpj project file format version "${version}" is older than the current ` +
          `format "${KPJ_CURRENT_FORMAT_VERSION}".`,
    hint:
      version === undefined
        ? `Open the project in a current Keyman Developer so it is rewritten in the ` +
          `current format (<Version>${KPJ_CURRENT_FORMAT_VERSION}</Version>).`
        : `Open the project in a current Keyman Developer so it is rewritten at format ` +
          `version ${KPJ_CURRENT_FORMAT_VERSION}.`,
  });
}

/** 2.7 */
export function checkKpjVersionBumped(facts: KpjFacts): CheckResult {
  const version = versionOf(facts);
  if (version === null)
    return checkPassed("KM_LINT_KPJ_VERSION_BUMPED", ["No .kpj text supplied to check."]);
  if (version === undefined)
    return checkPassed("KM_LINT_KPJ_VERSION_BUMPED", [
      "No <Version> element: not bumped past the current format (outdated is 1.10b's finding).",
    ]);
  if (compareKpjVersions(version, KPJ_CURRENT_FORMAT_VERSION) <= 0)
    return checkPassed("KM_LINT_KPJ_VERSION_BUMPED", [
      `Format version "${version}" (current: ${KPJ_CURRENT_FORMAT_VERSION}): not bumped.`,
    ]);
  return failOne({ code: "KM_LINT_KPJ_VERSION_BUMPED",
    file: facts.kpjPath!,
    message: `The .kpj project file format version "${version}" is newer than the current ` +
      `format "${KPJ_CURRENT_FORMAT_VERSION}" — the file-format version must not be ` +
      `bumped with the keyboard version.`,
    hint: `Leave the .kpj <Options><Version> at the current file-format version ` +
      `(${KPJ_CURRENT_FORMAT_VERSION}); bump only the keyboard version.`,
  });
}
