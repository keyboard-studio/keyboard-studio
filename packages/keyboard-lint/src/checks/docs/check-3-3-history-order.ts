// Check 3.3 — KM_LINT_HISTORY_ORDER
// Criteria ("3.3-history-recent-change-at-top"): "Most recent change entry
// is at the top of the file."

import type { DocLintInput } from "@keyboard-studio/contracts";
import { compareVersions, docFail, docMemberPath, entryNoun, passedFile, versionedEntries } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** HISTORY.md's top entry is the newest version present. */
export function checkHistoryOrder(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HISTORY_ORDER";
  const text = input.members["history-md"];
  if (text === undefined) return checkPassed(code, ["No HISTORY.md to check."]);
  const path = docMemberPath("history-md", input.keyboardId);
  const entries = versionedEntries(text);
  if (entries.length < 2)
    return passedFile(code, path, `Only ${entries.length} versioned ${entryNoun(entries.length)} — ` +
      `nothing to order.`);
  const top = entries[0]!;
  const newest = entries.reduce((a, e) => (compareVersions(e.version, a.version) > 0 ? e : a), top);
  if (top.version === newest.version)
    return passedFile(code, path, `Top entry is version ${top.version}, the newest of ${entries.length} entries.`);
  return docFail(code, {
    code: "KM_LINT_HISTORY_ORDER", file: path,
    message: `HISTORY.md's top entry is version ${top.version}, but ${newest.version} is a newer entry ` +
      `further down the file.`,
    hint: `Move the ${newest.version} entry to the top of HISTORY.md so the most recent change is listed first.`,
  });
}
