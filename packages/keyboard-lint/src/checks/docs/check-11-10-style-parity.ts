// Check 11.10 — KM_LINT_PHP_HTM_STYLE_MISMATCH
// Criteria ("11.10-php-htm-style-parity"): "CSS in `welcome.htm` and `.php`
// are identical modulo non-rendering whitespace."

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, arraysEqual, docMemberPath, extractInlineStyles, passedFile, pluralS } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** Welcome and help pages carry the same inline CSS, modulo whitespace. */
export function checkStyleParity(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_HTM_STYLE_MISMATCH";
  const welcome = input.members["welcome-htm"];
  const help = input.members["help-php"];
  if (welcome === undefined || help === undefined)
    return checkPassed(code, ["welcome.htm or help.php absent — nothing to compare."]);
  const welcomeStyles = extractInlineStyles(welcome);
  const path = docMemberPath("help-php", input.keyboardId);
  if (arraysEqual(welcomeStyles, extractInlineStyles(help)))
    return passedFile(
      code, path,
      `${welcomeStyles.length} inline style${pluralS(welcomeStyles.length)} identical modulo whitespace.`,
    );
  return docFail(code, {
    code: "KM_LINT_PHP_HTM_STYLE_MISMATCH", file: path,
    message: `source/welcome/welcome.htm and ${path} have different inline CSS.`,
    hint: `Keep inline styles identical between the welcome page and the help page ` +
      `(non-rendering whitespace differences are fine).`,
  });
}
