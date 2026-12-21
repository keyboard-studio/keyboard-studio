// Check 15.3 — KM_LINT_DEPRECATED_KPS_LINKAGE_MISSING (spec 084). The
// legacy ID must be listed Deprecated in .kps Related packages; that it
// is the *correct* legacy keyboard is not bundle-decidable. Fires only
// when deprecationInPlay (mirrors the §15 gate).

import { checkPassed, failOne, type CheckResult } from "./_shared.js";

export function deprecatedRelatedPackageIds(kpsText: string): string[] {
  const ids: string[] = [];
  for (const m of kpsText.matchAll(/<RelatedPackage\b[^>]*>/gi)) {
    if (!/Relationship\s*=\s*"deprecates"/i.test(m[0])) continue;
    const id = /ID\s*=\s*"([^"]+)"/i.exec(m[0])?.[1];
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

/** 15.3 */
export function checkDeprecatedKpsLinkage(
  kpsText: string | undefined,
  deprecationInPlay: boolean,
  kpsPath: string,
): CheckResult {
  if (!deprecationInPlay)
    return checkPassed("KM_LINT_DEPRECATED_KPS_LINKAGE_MISSING", [
      "No deprecation in play: linkage check is moot.",
    ]);
  const ids = kpsText === undefined ? [] : deprecatedRelatedPackageIds(kpsText);
  if (ids.length > 0)
    return checkPassed("KM_LINT_DEPRECATED_KPS_LINKAGE_MISSING", [
      `Deprecated package(s) linked: ${ids.join(", ")}.`,
    ]);
  return failOne({ code: "KM_LINT_DEPRECATED_KPS_LINKAGE_MISSING",
    file: kpsPath,
    message: "This keyboard deprecates a legacy keyboard, but its .kps Related packages " +
      'list no package with Relationship="deprecates".',
    hint: 'Add a <RelatedPackage ID="<legacy package id>" Relationship="deprecates"/> entry to the .kps.',
  });
}
