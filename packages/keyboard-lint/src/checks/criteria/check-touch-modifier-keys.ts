// Check 18.17 — KM_LINT_TOUCH_MODIFIER_KEYS.

import type { TouchKeyIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import { touchModifierKeyPatch } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed as pass, type CheckResult, criteriaFinding } from "./_shared.js";

const CODE = "KM_LINT_TOUCH_MODIFIER_KEYS";

const withNested = (key: TouchKeyIR): TouchKeyIR[] =>
  [key, ...(key.sk ?? []).flatMap(withNested), ...(key.multitap ?? []).flatMap(withNested)];

/** 18.17 — consistent Ctrl/RAlt touch keys. `ir` undefined means no touch layout. */
export function checkTouchModifierKeys(ir: TouchLayoutIR | undefined, path: string): CheckResult {
  if (ir === undefined) {
    return pass(CODE, ["No touch layout: the touch modifier keys do not apply."]);
  }
  const findings: ReturnType<typeof criteriaFinding>[] = [];
  let modifierKeys = 0;
  for (const platform of ir.platforms) {
    const ids = new Set(platform.layers.map((l) => l.id));
    for (const layer of platform.layers) {
      const bad = layer.rows.flatMap((r) => r.keys).flatMap(withNested)
        .filter((key) => /^K_(L|R)?(CONTROL|ALT)$/.test(key.id))
        .flatMap((key) => {
          modifierKeys += 1;
          const fields = Object.keys(touchModifierKeyPatch(layer.id, key, ids));
          return fields.length > 0 ? [`${key.id} "${key.text ?? ""}" (${fields.join(", ")})`] : [];
        });
      if (bad.length > 0) {
        findings.push(criteriaFinding({
            code: "KM_LINT_TOUCH_MODIFIER_KEYS", file: path,
            message: `Platform "${platform.id}", layer "${layer.id}": inconsistent Ctrl/RAlt keys: ${bad.join("; ")}.`,
            hint: "Use id K_RALT with the label *RAlt* (or *Ctrl*), point nextlayer at the Ctrl/RAlt layer (or its shift/caps variant), and give the key sp 2 on the layer it opened.",
          }));
      }
    }
  }
  if (findings.length > 0) return checkFailed(CODE, findings);
  if (modifierKeys === 0) {
    return pass(CODE, ["No Ctrl or RAlt keys on the touch layout: nothing to check."]);
  }
  return pass(CODE, [`Checked ${modifierKeys} Ctrl/RAlt touch key(s): all follow the convention.`]);
}
