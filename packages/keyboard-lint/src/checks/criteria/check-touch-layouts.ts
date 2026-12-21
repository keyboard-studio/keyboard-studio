// Check 7.19 — KM_LINT_REDUNDANT_TOUCH_LAYOUTS (spec 084 Batch 2).

import type { TouchLayoutIR } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed as pass, type CheckResult, criteriaFinding } from "./_shared.js";

/** Canonical string form of one platform's layers, for comparison. */
const canonicalLayers = (platform: TouchLayoutIR["platforms"][number]): string =>
  JSON.stringify(platform.layers.map((layer) => ({ id: layer.id,
    rows: layer.rows.map((row) => row.keys.map((key) => ({ id: key.id, text: key.text ?? "" }))) })));

/** 7.19 — phone and tablet platforms both present with identical layers → finding. */
export function checkRedundantTouchLayouts(touchLayout: TouchLayoutIR, touchLayoutPath: string): CheckResult {
  const code = "KM_LINT_REDUNDANT_TOUCH_LAYOUTS";
  const phone = touchLayout.platforms.find((p) => p.id === "phone");
  const tablet = touchLayout.platforms.find((p) => p.id === "tablet");
  if (phone === undefined || tablet === undefined)
    return pass(code, [
      `Only ${phone === undefined ? "tablet" : "phone"} platform present: nothing redundant.`]);
  if (phone.layers.length === 0)
    return pass(code, ["Phone layout has no layers: nothing redundant."]);
  if (canonicalLayers(phone) !== canonicalLayers(tablet))
    return pass(code, [
      `Phone (${phone.layers.length} layer(s)) and tablet (${tablet.layers.length} layer(s)) layouts differ.`]);
  return checkFailed("KM_LINT_REDUNDANT_TOUCH_LAYOUTS", [criteriaFinding({
    code: "KM_LINT_REDUNDANT_TOUCH_LAYOUTS", file: touchLayoutPath,
    message: "The phone and tablet touch layouts are identical; one of them is redundant.",
    hint: "Remove the duplicate platform layout — Keyman uses the remaining layout for both form factors.",
    })]);
}
