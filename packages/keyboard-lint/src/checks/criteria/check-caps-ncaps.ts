// Check 7.26 — KM_LINT_CAPS_NCAPS_INCONSISTENT (kmc KM020AD). If any rule
// for a key tests CAPS/NCAPS, none may omit it: a bare `[K_A]` matches
// every caps state and overlaps the caps rules (#4185, #4150). IR walk,
// so strings/comments/deadkeys cannot confuse it.

import { ruleKeystrokeLoose, type KeyboardIR } from "@keyboard-studio/contracts";
import { checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";

/** 7.26 */
export function checkCapsNcapsConsistent(ir: KeyboardIR, keyboardId: string): CheckResult {
  // Key name (uppercased) -> [rules with caps handling, rules without].
  const byKey = new Map<string, [number, number]>();
  for (const group of ir.groups)
    for (const rule of group.rules) {
      const el = ruleKeystrokeLoose(rule);
      if (el?.kind !== "vkey") continue;
      const name = el.name.toUpperCase();
      const entry = byKey.get(name) ?? [0, 0];
      entry[el.modifiers.some((m) => m === "CAPS" || m === "NCAPS") ? 0 : 1] += 1;
      byKey.set(name, entry);
    }
  const offenders = [...byKey].filter(([, [withCaps, without]]) => withCaps > 0 && without > 0);
  if (offenders.length > 0)
    return failOne({ code: "KM_LINT_CAPS_NCAPS_INCONSISTENT",
      file: kmnPath(keyboardId),
      message: `Key(s) with inconsistent CAPS/NCAPS handling (some rules test CAPS/NCAPS, ` +
      `others omit it): ${offenders.map(([name]) => name).join(", ")}.`,
      hint: "Add the NCAPS modifier to the rules that omit it, so the key behaves " +
      "consistently with Caps Lock on and off.",
    });
  return checkPassed("KM_LINT_CAPS_NCAPS_INCONSISTENT", [
    `Checked ${byKey.size} referenced key(s): CAPS/NCAPS handling is consistent per key.`,
  ]);
}
