// Check 11.7 — KM_LINT_PHP_PAGENAME_FORMAT
// Criteria ("11.7-php-pagename-format"): "`.php` `pagename` follows the
// standard help-site format" (contracts/help-header.md).

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, expectedPagename, parsePagename, passedFile } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** The help page's `$pagename` matches the format for the display name. */
export function checkPagenameFormat(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_PAGENAME_FORMAT";
  const text = input.members["help-php"];
  if (text === undefined) return checkPassed(code, ["No help.php to check."]);
  const path = docMemberPath("help-php", input.keyboardId);
  const actual = parsePagename(text);
  if (actual === null) return passedFile(code, path, "No $pagename assignment — nothing to check.");
  const expected = expectedPagename(input.displayName);
  if (actual === expected) return passedFile(code, path, `$pagename is "${actual}".`);
  return docFail(code, {
    code: "KM_LINT_PHP_PAGENAME_FORMAT", file: path,
    message: `${path}'s $pagename is "${actual}"; expected "${expected}".`,
    hint: `Set $pagename to "${expected}" — the display name, plus " Keyboard Help" ` +
      `(or " Help" if the name already ends in "Keyboard").`,
  });
}
