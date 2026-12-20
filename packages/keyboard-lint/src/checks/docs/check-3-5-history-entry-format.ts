// Check 3.5 — KM_LINT_HISTORY_ENTRY_FORMAT
// Criteria ("3.5-history-entry-format"): "Each entry follows `<version>
// (<YYYY-MM-DD>)` format ... and bullet items." Both ATX and setext shapes.

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, entryNoun, parseHistoryEntries, passedFile } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** Every entry heading is `<version> (<YYYY-MM-DD>)` plus bullet lines only. */
export function checkHistoryEntryFormat(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HISTORY_ENTRY_FORMAT";
  const text = input.members["history-md"];
  if (text === undefined) return checkPassed(code, ["No HISTORY.md to check."]);
  const path = docMemberPath("history-md", input.keyboardId);
  const entries = parseHistoryEntries(text);
  const bad = entries.filter(
    (e) => e.version === null || !e.dateValid || e.bullets.length === 0 || e.strayLines.length > 0,
  );
  if (bad.length === 0)
    return passedFile(code, path, `All ${entries.length} ${entryNoun(entries.length)} follow the format.`);
  const headings = bad.map((e) => (e.headingRaw !== "" ? e.headingRaw : "(unparsable heading)")).join(", ");
  return docFail(code, {
    code: "KM_LINT_HISTORY_ENTRY_FORMAT", file: path,
    message: `HISTORY.md ${entryNoun(bad.length)} not in "<version> (<YYYY-MM-DD>)" plus bullet-list ` +
      `format: ${headings}.`,
    hint: `Format each HISTORY.md entry as "## <version> (<YYYY-MM-DD>)" (or the same text underlined ` +
      `with hyphens) followed by one ` +
      `or more "* " or "- " bullet lines.`,
  });
}
