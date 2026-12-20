// Checks 3.6 and 7.1 — KM_LINT_HISTORY_VERSION_MISMATCH / KM_LINT_KMN_VERSION_MISMATCH
// 3.6 "Top HISTORY.md entry version matches the `.kmn` version"; 7.1 the same
// fact from the `.kmn` side (contracts/lint-checks.md). One comparison, both
// codes at most once each, message naming both versions (spec 080 US7-1).

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docMemberPath, passedFile, versionedEntries } from "./_shared.js";
import { checkFailed, checkPassed, criteriaFinding, type CheckResult } from "../criteria/_shared.js";

/** HISTORY.md's top version matches the `.kmn` version; both codes if not. */
export function checkHistoryVersionMatch(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HISTORY_VERSION_MISMATCH";
  const text = input.members["history-md"];
  if (text === undefined) return checkPassed(code, ["No HISTORY.md to check."]);
  const path = docMemberPath("history-md", input.keyboardId);
  const top = versionedEntries(text)[0];
  if (top === undefined) return passedFile(code, path, "No versioned entries in HISTORY.md.");
  if (top.version === input.keyboardVersion)
    return passedFile(code, path, `HISTORY version "${top.version}" matches .kmn version "${input.keyboardVersion}".`);
  const message = `HISTORY.md's top entry is version ${top.version}, but the .kmn file's ` +
      `version is ${input.keyboardVersion}.`;
  return checkFailed(code, [
    criteriaFinding({
      code: "KM_LINT_HISTORY_VERSION_MISMATCH", file: path, message,
      hint: `Update HISTORY.md's top entry to version ${input.keyboardVersion} to match the .kmn file, ` +
        `or bump the .kmn version to ${top.version}.`,
    }),
    criteriaFinding({
      code: "KM_LINT_KMN_VERSION_MISMATCH", file: `source/${input.keyboardId}.kmn`, message,
      hint: `Update the .kmn file's version to ${top.version} to match HISTORY.md's top entry, ` +
        `or update HISTORY.md's top entry to ${input.keyboardVersion}.`,
    }),
  ]);
}
