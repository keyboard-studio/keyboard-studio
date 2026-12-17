// Check 11.9 — KM_LINT_PHP_HTM_BODY_MISMATCH
// Criteria (criteria.json "11.9-php-htm-body-parity"): "`welcome.htm` and
// `.php` body content are identical after stripping headers and normalizing
// whitespace" (spec 080 US7-3).

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docMemberPath, normalizeDocBody } from "./_shared.js";
import { checkFailed, checkPassed, type CheckResult } from "../criteria/_shared.js";

/**
 * Check that the welcome page and the help page render the same body
 * content, once the help page's PHP header, the welcome-only "Keyboard
 * Layout" section and `Start Using <name>` title heading, and inline
 * `style` attributes (11.10's comparison) are stripped and whitespace is
 * normalized.
 *
 * @param input - Documentation check input (uses `members["welcome-htm"]`
 *   and `members["help-php"]`).
 */
export function checkBodyParity(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_HTM_BODY_MISMATCH";
  const welcome = input.members["welcome-htm"];
  const help = input.members["help-php"];
  if (welcome === undefined || help === undefined)
    return checkPassed(code, ["welcome.htm or help.php absent — nothing to compare."]);

  const path = docMemberPath("help-php", input.keyboardId);
  if (normalizeDocBody(welcome, { welcomeTitle: true }) === normalizeDocBody(help))
    return checkPassed(code, [
      "File: " + path,
      "welcome.htm and help.php bodies match after normalization.",
    ]);

  return checkFailed(code, [
    {
      code: "KM_LINT_PHP_HTM_BODY_MISMATCH",
      severity: "warning",
      layer: "C",
      message: `source/welcome/welcome.htm and ${path} bodies differ after stripping headers, the welcome title heading, and inline styles, and normalizing whitespace.`,
      location: { file: path, line: 0 },
      hint: `Keep the welcome page and help page body content identical — only the help page's header, the welcome page's title heading and layout images, and inline styles may differ.`,
    },
  ]);
}
