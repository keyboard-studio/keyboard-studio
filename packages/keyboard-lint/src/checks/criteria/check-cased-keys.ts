// Check 7.28 — KM_LINT_CASEDKEYS_MISSING. Cased-script keyboards must
// declare store(&CasedKeys) (Keyman 14+) or Caps Lock does nothing /
// needs legacy CAPS rules. Mnemonic layouts exempt (kmc rejects the pair).

import {
  buildProducedSet,
  casedKeySet,
  declaredCasedKeys,
  isMnemonicLayout,
  keyPlaneOutputs,
  storeItemText,
  type KeyboardIR,
} from "@keyboard-studio/contracts";
import { checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";

function systemStoreValue(ir: KeyboardIR, name: string): string | undefined {
  const store = ir.stores.find((s) => s.isSystem && s.name.toUpperCase() === name);
  return store?.items.map((item) => storeItemText(item)).join("").trim();
}

/** 7.28 */
export function checkCasedKeysDeclared(ir: KeyboardIR, keyboardId: string, bcp47?: string): CheckResult {
  if (systemStoreValue(ir, "CASEDKEYS") !== undefined) {
    const declared = declaredCasedKeys(ir) ?? new Set<string>();
    const wanted = casedKeySet(ir, { floor: [], ...(bcp47 !== undefined ? { bcp47 } : {}) });
    const outputs = keyPlaneOutputs(ir);
    const missing = wanted.keys.filter((k) => !declared.has(k));
    if (missing.length === 0)
      return checkPassed("KM_LINT_CASEDKEYS_MISSING", ["store(&CasedKeys) is declared."]);
    const pairOf = (vkey: string): string => {
      const planes = outputs.get(vkey) ?? {};
      const [lo, hi] =
        planes.base !== undefined && planes.shift !== undefined
          ? [planes.base, planes.shift]
          : [planes.ralt, planes["shift-ralt"]];
      return lo !== undefined && hi !== undefined ? `[${vkey}] (${lo}/${hi})` : `[${vkey}]`;
    };
    const info = wanted.conflicts.map(
      (c) => `not added: ${c.plane} output on ${c.vkey} is ${c.unshifted}/${c.shifted}`,
    );
    return failOne({ code: "KM_LINT_CASEDKEYS_MISSING",
      file: kmnPath(keyboardId),
      message: `store(&CasedKeys) misses keys with a case pair: ${missing.map(pairOf).join(", ")}.` +
      `${info.length > 0 ? ` (${info.join("; ")})` : ""}`,
      hint: "Add the missing keys to store(&CasedKeys) so Caps Lock shifts them too.",
    });
  }
  if (isMnemonicLayout(ir))
    return checkPassed("KM_LINT_CASEDKEYS_MISSING", ["Mnemonic layout: &CasedKeys does not apply."]);
  const cased = [...buildProducedSet(ir)].find((glyph) =>
    [...glyph].some((ch) => ch.toLowerCase() !== ch.toUpperCase()),
  );
  if (cased === undefined)
    return checkPassed("KM_LINT_CASEDKEYS_MISSING", [
      "No cased letters produced: &CasedKeys does not apply.",
    ]);
  return failOne({ code: "KM_LINT_CASEDKEYS_MISSING",
    file: kmnPath(keyboardId),
    message: `The keyboard produces cased letters (e.g. "${cased}") but does not declare ` +
      `store(&CasedKeys), so Caps Lock will not shift its letter keys.`,
    hint: "Add store(&CasedKeys) listing the letter keys (e.g. [K_A] .. [K_Z]), raise " +
      "&VERSION to at least 14.0, and remove any CAPS/NCAPS rules it replaces.",
  });
}
