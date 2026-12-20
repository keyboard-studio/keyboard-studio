// Check 7.20 — KM_LINT_TOUCH_LAYOUT_FONT_MISMATCH (spec 084 Batch 1).

import type { TouchLayoutIR } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, type CheckResult, criteriaFinding } from "./_shared.js";

/** 7.20 — phone and tablet declare different fonts → finding. */
export function checkTouchLayoutFontMismatch(touchLayout: TouchLayoutIR, touchLayoutPath: string): CheckResult {
  const code = "KM_LINT_TOUCH_LAYOUT_FONT_MISMATCH";
  const phone = touchLayout.platforms.find((p) => p.id === "phone");
  const tablet = touchLayout.platforms.find((p) => p.id === "tablet");
  const shown = (f: string | undefined): string => (f === undefined ? "undeclared" : `"${f}"`);
  if (phone?.font === undefined || tablet?.font === undefined)
    return checkPassed(code, [
      `Moot: phone font ${shown(phone?.font)}, tablet font ${shown(tablet?.font)} — no selection to disagree with.`]);
  if (phone.font === tablet.font)
    return checkPassed(code, [`Phone and tablet both use "${phone.font}".`]);
  return checkFailed("KM_LINT_TOUCH_LAYOUT_FONT_MISMATCH", [criteriaFinding({
    code: "KM_LINT_TOUCH_LAYOUT_FONT_MISMATCH", file: touchLayoutPath,
    message: `Touch layout font differs between platforms: phone uses "${phone.font}" but tablet uses "${tablet.font}".`,
    hint: "Select the same font for the phone and tablet layouts.",
    })]);
}
