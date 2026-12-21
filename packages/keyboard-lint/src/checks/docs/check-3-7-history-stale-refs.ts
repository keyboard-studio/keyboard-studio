// Check 3.7 — KM_LINT_HISTORY_STALE_FILE_REFS
// Criteria ("3.7-history-bullets-no-deleted-files"): "HISTORY.md bullets do
// not reference files that no longer exist in the keyboard."

import type { LintFinding, DocLintInput } from "@keyboard-studio/contracts";
import { docMemberPath, parseHistoryEntries, passedFile, pluralS } from "./_shared.js";
import { checkFailed, checkPassed, criteriaFinding, type CheckResult } from "../criteria/_shared.js";

/** No HISTORY.md bullet references a since-deleted file (one finding each). */
export function checkHistoryStaleFileRefs(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HISTORY_STALE_FILE_REFS";
  const text = input.members["history-md"];
  if (text === undefined) return checkPassed(code, ["No HISTORY.md to check."]);
  const path = docMemberPath("history-md", input.keyboardId);
  if (input.deletedFilenames.length === 0)
    return passedFile(code, path, "No deleted files to check references against.");
  const findings: LintFinding[] = [];
  let bulletCount = 0;
  for (const entry of parseHistoryEntries(text))
    for (const bullet of entry.bullets) {
      bulletCount++;
      const deleted = input.deletedFilenames.find((f) => bullet.includes(f));
      if (deleted !== undefined)
        findings.push(criteriaFinding({
          code: "KM_LINT_HISTORY_STALE_FILE_REFS", file: path,
          message: `HISTORY.md bullet "${bullet}" references "${deleted}", which no longer exists in the keyboard.`,
          hint: `Remove or update the HISTORY.md reference to "${deleted}" since that file was deleted.`,
        }));
    }
  if (findings.length === 0)
    return passedFile(code, path, `All ${bulletCount} bullet file reference${pluralS(bulletCount)} resolve.`);
  return checkFailed(code, findings);
}
