// Check 11.5 — KM_LINT_HTML_NOT_WELL_FORMED
// Criteria ("11.5-php-htm-html-wellformed"): "HTML in `welcome.htm` and
// `.php` is well-formed — balanced tags, no unclosed elements." Implemented
// with the tag-balance scanner in `_shared.ts`, not DOMParser (spec 080 R7).

import type { DocLintInput, DocMemberId } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, findUnbalancedTags, passedFile, stripPhpHeader } from "./_shared.js";
import { checkPassed, mergeResults, type CheckResult } from "../criteria/_shared.js";

/** welcome.htm and the help page's HTML have balanced, properly closed tags. */
export function checkHtmlWellFormed(input: DocLintInput): CheckResult {
  const code = "KM_LINT_HTML_NOT_WELL_FORMED";
  const results = (["welcome-htm", "help-php"] as const satisfies readonly DocMemberId[]).map((member) => {
    const raw = input.members[member];
    if (raw === undefined) return checkPassed(code, []);
    const path = docMemberPath(member, input.keyboardId);
    // The help page's PHP header is not HTML; scan the body only (as 11.9/11.10).
    const unbalanced = findUnbalancedTags(member === "help-php" ? stripPhpHeader(raw) : raw);
    if (unbalanced.length === 0) return passedFile(code, path, "HTML well-formed.");
    const tags = [...new Set(unbalanced.map((u) => u.tag))].join(", ");
    return docFail(code, {
      code: "KM_LINT_HTML_NOT_WELL_FORMED", file: path,
      message: `${path} has unbalanced or unclosed HTML element(s): ${tags}.`,
      hint: `Check that every opening tag (${tags}) in ${path} has a matching, properly nested closing tag.`,
    });
  });
  const merged = mergeResults(...results);
  return { code, findings: merged.findings, verified: merged.verifiedByCode.get(code) ?? [] };
}
