// Check 3.4 — KM_LINT_HISTORY_TRUNCATED
// Criteria ("3.4-history-cumulative"): "HISTORY.md is cumulative — prior
// entries are preserved, not overwritten." Fires when a base entry present
// at instantiation (`startHistoryMdText`, data-model.md §7) is missing.

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, entryNoun, passedFile, versionedEntries } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** Every base HISTORY.md entry is still present (by version + date). */
export function checkHistoryCumulative(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HISTORY_TRUNCATED";
  const baseText = input.startHistoryMdText;
  const currentText = input.members["history-md"];
  if (baseText === undefined || currentText === undefined)
    return checkPassed(code, ["No base HISTORY.md to compare against."]);
  const baseEntries = versionedEntries(baseText);
  if (baseEntries.length === 0) return checkPassed(code, ["No base entries to preserve."]);
  const key = (e: { version: string; date: string | null }) => `${e.version}\u0000${e.date ?? ""}`;
  const currentKeys = new Set(versionedEntries(currentText).map(key));
  const missing = baseEntries.filter((e) => !currentKeys.has(key(e)));
  if (missing.length === 0)
    return passedFile(
      code, docMemberPath("history-md", input.keyboardId),
      `All ${baseEntries.length} base ${entryNoun(baseEntries.length)} preserved.`,
    );
  const versions = missing.map((e) => e.version).join(", ");
  return docFail(code, {
    code: "KM_LINT_HISTORY_TRUNCATED", file: docMemberPath("history-md", input.keyboardId),
    message: `HISTORY.md is missing ${missing.length === 1 ? "an entry" : "entries"} from the base ` +
      `keyboard: ${versions}.`,
    hint: `Restore the ${versions} HISTORY.md ${entryNoun(missing.length)} instead of overwriting it — ` +
      `HISTORY.md must be cumulative.`,
  });
}
