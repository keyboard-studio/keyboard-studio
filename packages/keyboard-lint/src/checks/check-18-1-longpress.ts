// Check 18.1 — KM_WARN_LONGPRESS_OVERSIZE: no long-press menu over 8 options
// (warning) or the hard cap of 10 (error). One finding per offending key.

import type { LintFinding, TouchLayoutIR } from "@keyboard-studio/contracts";
import { makeLocation, walkTouchKeys } from "./_shared.js";
import { checkFailed, checkPassed, type CheckResult } from "./criteria/_shared.js";

const WARN_THRESHOLD = 8;
const ERROR_THRESHOLD = 10;

/** Met details name the largest menu found — a numeric check shows its measured value. */
export function checkLongpress(ir: TouchLayoutIR, touchLayoutPath: string): CheckResult {
  const code = "KM_WARN_LONGPRESS_OVERSIZE";
  const findings: LintFinding[] = [];
  let maxCount = 0;
  let maxKeyId: string | undefined;

  walkTouchKeys(ir, ({ key }) => {
    const count = key.sk?.length ?? 0;
    if (count > maxCount) { maxCount = count; maxKeyId = key.id; }
    if (count > WARN_THRESHOLD) {
      findings.push({
        // Literal for the source scanner (criteriaCatalog.test.ts).
        code: "KM_WARN_LONGPRESS_OVERSIZE",
        severity: count > ERROR_THRESHOLD ? "error" : "warning",
        layer: "C",
        message: `Key "${key.id}" has ${count} longpress option(s); the recommended maximum is ${WARN_THRESHOLD} ` +
          `(hard cap ${ERROR_THRESHOLD}).`,
        location: makeLocation(touchLayoutPath),
        hint: `Reduce the ${count} longpress options on "${key.id}" to ${WARN_THRESHOLD} or fewer ` +
          `to keep the menu usable on phone screens.`,
      });
    }
  });

  if (findings.length > 0) return checkFailed(code, findings);
  const detail = maxCount === 0 ? "No long-press menus." : `Max long-press options: ${maxCount} (key "${maxKeyId}").`;
  return checkPassed(code, [detail]);
}
