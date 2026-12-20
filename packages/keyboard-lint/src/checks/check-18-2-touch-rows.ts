// Check 18.2 — KM_WARN_TOUCH_ROW_COUNT: 4-5 rows on phone, exactly 5 on
// tablet, no desktop rule. One finding per offending platform+layer combo.

import type { LintFinding, TouchLayoutIR } from "@keyboard-studio/contracts";
import { makeLocation } from "./_shared.js";
import { checkFailed, checkPassed, type CheckResult } from "./criteria/_shared.js";

const RULES: Partial<Record<string, { min: number; max: number }>> = {
  phone: { min: 4, max: 5 },
  tablet: { min: 5, max: 5 },
};

/** Met details name the measured row count per platform. */
export function checkTouchRows(ir: TouchLayoutIR, touchLayoutPath: string): CheckResult {
  const code = "KM_WARN_TOUCH_ROW_COUNT";
  const findings: LintFinding[] = [];
  const measured: string[] = [];

  for (const platform of ir.platforms) {
    const rule = RULES[platform.id];
    if (!rule) continue;
    const counts = [...new Set(platform.layers.map((l) => l.rows.length))].sort((a, b) => a - b);
    if (counts.length > 0) {
      measured.push(`${platform.id.charAt(0).toUpperCase() + platform.id.slice(1)}: ${counts.join("/")} rows`);
    }
    const expected = rule.min === rule.max ? `exactly ${rule.min}` : `${rule.min}-${rule.max}`;
    for (const layer of platform.layers) {
      const rowCount = layer.rows.length;
      if (rowCount < rule.min || rowCount > rule.max) {
        findings.push({
          // Literal for the source scanner (criteriaCatalog.test.ts).
          code: "KM_WARN_TOUCH_ROW_COUNT",
          severity: "warning",
          layer: "C",
          message: `Platform "${platform.id}" layer "${layer.id}" has ${rowCount} row(s); expected ${expected}.`,
          location: makeLocation(touchLayoutPath),
          hint: `Adjust layer "${layer.id}" on ${platform.id} to ${expected} row(s) ` +
            `to meet the DISCUS platform guideline.`,
        });
      }
    }
  }

  return findings.length > 0 ? checkFailed(code, findings) : checkPassed(code, measured);
}
