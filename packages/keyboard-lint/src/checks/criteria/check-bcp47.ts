// Checks 12.2 / 12.3 / 12.4 / 10.6 — BCP47 subtags (spec 084). Region
// `001` never allowed (12.4); 10.6 flags any 3-digit M.49 region; 12.3
// allows numeric only when attested contrastive. A 3-digit subtag past
// the primary subtag can only be a region, so one scan settles all.

import { ISO_639_5_COLLECTIVE_CODES, regionSubtagOf } from "@keyboard-studio/contracts";
import { checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";

export function primaryLanguageSubtag(tag: string): string {
  return (tag.split("-")[0] ?? "").toLowerCase();
}

export function tagUsesRegion001(tag: string): boolean {
  return regionSubtagOf(tag) === "001";
}

export { regionSubtagOf };

export function tagUsesNumericRegion(tag: string): boolean {
  const region = regionSubtagOf(tag);
  return region !== undefined && /^[0-9]{3}$/.test(region);
}

/** 12.2 */
export function checkIso6395Collective(tags: readonly string[], keyboardId: string): CheckResult {
  const offenders = [...new Set(tags.filter((t) => ISO_639_5_COLLECTIVE_CODES.has(primaryLanguageSubtag(t))))];
  if (offenders.length === 0)
    return checkPassed("KM_LINT_ISO_639_5_LANG_CODE", [
      `File: ${kmnPath(keyboardId)}`,
      `Checked ${tags.length} tag(s): no ISO 639-5 collective codes.`,
    ]);
  return failOne({ code: "KM_LINT_ISO_639_5_LANG_CODE",
    file: kmnPath(keyboardId),
    message: `BCP47 tag(s) use an ISO 639-5 collective (language-group) code as the language: ${offenders.join(", ")}.`,
    hint: "Replace the collective code with the specific language's ISO 639 code.",
  });
}

// 12.3 — numeric + unattested → finding. Foreign mode has no attestation,
// so numeric is always a finding there.
export function checkNumericRegionContrastive(
  tags: readonly string[],
  keyboardId: string,
  attested: boolean,
): CheckResult {
  const offenders = [...new Set(tags.filter(tagUsesNumericRegion))];
  if (offenders.length === 0)
    return checkPassed("KM_LINT_NUMERIC_REGION_NON_CONTRASTIVE", ["No numeric region subtags in the tags."]);
  if (attested)
    return checkPassed("KM_LINT_NUMERIC_REGION_NON_CONTRASTIVE", [
      `Numeric region(s) attested as explicitly contrastive: ${offenders.join(", ")}.`,
    ]);
  return failOne({ code: "KM_LINT_NUMERIC_REGION_NON_CONTRASTIVE",
    file: kmnPath(keyboardId),
    message: `BCP47 tag(s) use a numeric region subtag that is not attested as explicitly ` +
      `contrastive: ${offenders.join(", ")}.`,
    hint: "Use the alpha-2 region code, or — if the numeric region is deliberate and " +
      "contrastive — attest it on the criteria page.",
  });
}

/** 10.6 */
export function checkNumericRegionTag(tags: readonly string[], keyboardId: string): CheckResult {
  const offenders = [...new Set(tags.filter(tagUsesNumericRegion))];
  if (offenders.length === 0)
    return checkPassed("KM_LINT_KPS_NUMERIC_REGION_TAG", [
      `Checked ${tags.length} tag(s): no 3-digit region subtags.`,
    ]);
  return failOne({ code: "KM_LINT_KPS_NUMERIC_REGION_TAG",
    file: kmnPath(keyboardId),
    message: `BCP47 tag(s) use a 3-digit (M.49) region subtag: ${offenders.join(", ")}.`,
    hint: "Use the ISO alpha-2 region code instead of the numeric M.49 code, unless the numeric region is deliberate.",
  });
}

/** 12.4 */
export function checkRegion001(tags: readonly string[], keyboardId: string): CheckResult {
  const offenders = [...new Set(tags.filter(tagUsesRegion001))];
  if (offenders.length === 0)
    return checkPassed("KM_LINT_REGION_001_TAG", [`Checked ${tags.length} tag(s): no region 001.`]);
  return failOne({ code: "KM_LINT_REGION_001_TAG",
    file: kmnPath(keyboardId),
    message: `BCP47 tag(s) use region code 001: ${offenders.join(", ")}.`,
    hint: 'Replace region 001 ("world") with the specific region the keyboard targets, or drop the region subtag.',
  });
}
