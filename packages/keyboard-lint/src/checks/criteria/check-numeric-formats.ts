// Check 7.25 — KM_LINT_DEPRECATED_NUMERIC_FORMAT.

import { checkFailed, checkPassed, type CheckResult, criteriaFinding } from "./_shared.js";

/** Blank string literals and cut trailing comments, preserving line structure. */
function maskLine(line: string): string {
  let out = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote !== null) {
      if (ch === quote && line[i + 1] === quote) { out += "  "; i++; continue; } // doubled = escaped
      if (ch === quote) quote = null;
      out += " ";
    } else if (ch === "'" || ch === '"') { quote = ch; out += " "; }
    // Standalone `c` token outside a string starts a trailing comment.
    else if (/[cC]/.test(ch) && (i === 0 || /\s/.test(line[i - 1]!)) &&
      (i + 1 >= line.length || /\s/.test(line[i + 1]!))) break;
    else out += ch;
  }
  return out;
}

// Deadkey references `dk(1)` / `dk(name)` — numeric IDs are not character codes.
const DK_PARENS = /\b[dD][kK]\s*\([^)]*\)/g;
// Standalone deprecated notations: d<decimal> or x<hex>. \b keeps `0x1F`
// (the x is glued to the 0) and identifiers like `ad12` out of the match.
const DEPRECATED_TOKEN = /\b[dD][0-9]+\b|\b[xX][0-9a-fA-F]+\b/g;

/** 7.25 — one finding per line carrying a deprecated numeric format. */
export function checkDeprecatedNumericFormats(kmnText: string, path: string): CheckResult {
  const lines = kmnText.split(/\r?\n/);
  const offenderLines = lines.flatMap((line, idx) => {
    const tokens = [...new Set(maskLine(line).replace(DK_PARENS, "dk()").match(DEPRECATED_TOKEN) ?? [])];
    return tokens.length > 0 ? [{ line: idx + 1, tokens }] : [];
  });
  if (offenderLines.length > 0) {
    return checkFailed("KM_LINT_DEPRECATED_NUMERIC_FORMAT", [criteriaFinding({
    code: "KM_LINT_DEPRECATED_NUMERIC_FORMAT", file: path,
        message: `Deprecated decimal/hex character codes (use U+NNNN instead): ${offenderLines
          .map((o) => `line ${o.line} (${o.tokens.join(", ")})`)
          .join("; ")}.`,
        hint: "Rewrite each code in U+NNNN notation; the d### and x### formats are removed in Keyman 20.",
    })]);
  }
  return checkPassed("KM_LINT_DEPRECATED_NUMERIC_FORMAT", [
    `Scanned ${lines.length} line(s): no deprecated d###/x### character codes.`]);
}
