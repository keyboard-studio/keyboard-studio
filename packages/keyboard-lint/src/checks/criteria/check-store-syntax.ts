// Check 7.10 — KM_LINT_STORE_SYNTAX_INVALID (spec 084 Batch 1).

import type { LintFinding } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, type CheckResult, criteriaFinding } from "./_shared.js";

const STORE_LINE = /^\s*store\s*\(/i;

/** Scan one line's store RHS (text after the store name's `)`) for an unclosed string. */
function lineHasUnbalancedString(rhs: string): boolean {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < rhs.length; i++) {
    const ch = rhs[i]!;
    if (quote !== null) {
      if (ch === quote && rhs[i + 1] === quote) i++; // doubled = escaped quote
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    // Standalone `c` token outside a string starts a trailing comment.
    else if (/[cC]/.test(ch) && (i === 0 || /\s/.test(rhs[i - 1]!)) &&
      (i + 1 >= rhs.length || /\s/.test(rhs[i + 1]!))) return false;
  }
  return quote !== null;
}

/** 7.10 — one finding per store line whose string literals are unbalanced. */
export function checkStoreSyntax(kmnText: string, path: string): CheckResult {
  const code = "KM_LINT_STORE_SYNTAX_INVALID";
  const offenderFindings: LintFinding[] = [];
  let storeLines = 0;
  kmnText.split(/\r?\n/).forEach((line, idx) => {
    if (!STORE_LINE.test(line)) return;
    storeLines += 1;
    const close = line.indexOf(")");
    const bad = close === -1
      ? [`Line ${idx + 1}: store declaration has no closing ")" for its name.`,
         "Fix the store declaration's syntax so the .kmn parses cleanly."]
      : lineHasUnbalancedString(line.slice(close + 1))
        ? [`Line ${idx + 1}: store string literal has unbalanced quotes.`,
           "Close the string literal on the same line; double the delimiter to include a literal quote character."]
        : undefined;
    if (bad) offenderFindings.push(criteriaFinding({
    code: "KM_LINT_STORE_SYNTAX_INVALID", file: path, message: bad[0]!, hint: bad[1]! }));
  });
  if (offenderFindings.length > 0) return checkFailed(code, offenderFindings);
  if (storeLines === 0)
    return checkPassed(code, ["No store declarations to check."]);
  return checkPassed(code, [`Checked ${storeLines} store declaration line(s): all string literals balanced.`]);
}
