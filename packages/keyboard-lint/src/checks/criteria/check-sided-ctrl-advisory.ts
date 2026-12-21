// Check 7.30 — KM_LINT_SIDED_CTRL_ADVISORY (spec 114 FR-004).

import type { KeyboardIR } from "@keyboard-studio/contracts";
import { ruleKeystrokeLoose } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, type CheckResult, criteriaFinding, kmnPath } from "./_shared.js";
import { ALT_MODIFIERS, isBasicKeyboard } from "./_ctrl.js";

const SIDED_CTRL = new Set(["LCTRL", "RCTRL"]);

/** The `[PLANE KEY]` labels of every sided-Ctrl rule (without Alt). */
function sidedCtrlRules(ir: KeyboardIR, keyboardId: string): string[] {
  if (isBasicKeyboard(keyboardId)) return [];
  // Loose: audit every group, deadkey and context groups included.
  return ir.groups.flatMap((g) => g.rules.flatMap((rule) => {
    const vkey = ruleKeystrokeLoose(rule);
    if (vkey === undefined || vkey.kind !== "vkey") return [];
    const mods = vkey.modifiers.map((m) => m.toUpperCase());
    return mods.some((m) => SIDED_CTRL.has(m)) && !mods.some((m) => ALT_MODIFIERS.has(m))
      ? [`[${vkey.modifiers.join(" ")} ${vkey.name}]`] : [];
  }));
}

/** 7.30 — advisory on sided Ctrl rules. */
export function checkSidedCtrlAdvisory(ir: KeyboardIR, keyboardId: string): CheckResult {
  const rules = sidedCtrlRules(ir, keyboardId);
  if (rules.length === 0) {
    return checkPassed("KM_LINT_SIDED_CTRL_ADVISORY", ["No rule uses a left- or right-sided Ctrl modifier."]);
  }
  const list = rules.slice(0, 8).join(", ") + (rules.length > 8 ? `, and ${rules.length - 8} more` : "");
  return checkFailed("KM_LINT_SIDED_CTRL_ADVISORY", [criteriaFinding({
    code: "KM_LINT_SIDED_CTRL_ADVISORY", file: kmnPath(keyboardId),
    message: `${rules.length} rule${rules.length === 1 ? "" : "s"} use a left- or right-sided Ctrl modifier: ${list}. This is allowed, but an Alt-based placement is preferred.`,
    hint: "Consider moving these characters onto an Alt-based layer.",
    })]);
}
