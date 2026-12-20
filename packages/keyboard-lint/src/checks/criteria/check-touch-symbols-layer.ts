// Check 18.18 — KM_LINT_TOUCH_SYMBOLS_LAYER.

import type { TouchLayoutIR } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed as pass, type CheckResult, criteriaFinding } from "./_shared.js";

const CODE = "KM_LINT_TOUCH_SYMBOLS_LAYER";

/** Layers that are part of the symbols route and need no K_SYMBOLS link. */
export const isTouchSymbolFamilyLayer = (id: string): boolean => /^(symbol|numeric|currency)/i.test(id);

/** 18.18 — symbols layer present and linked. `ir` undefined means no touch layout. */
export function checkTouchSymbolsLayer(ir: TouchLayoutIR | undefined, path: string): CheckResult {
  if (ir === undefined) {
    return pass(CODE, ["No touch layout: the symbols layer does not apply."]);
  }
  const findings: ReturnType<typeof criteriaFinding>[] = [];
  const add = (message: string, hint: string): void => {
    findings.push(criteriaFinding({ code: "KM_LINT_TOUCH_SYMBOLS_LAYER", file: path, message, hint }));
  };
  const hasKey = (l: TouchLayoutIR["platforms"][number]["layers"][number], id: string): boolean =>
    l.rows.some((r) => r.keys.some((k) => k.id === id));
  let checkedPlatforms = 0;
  for (const platform of ir.platforms) {
    if (!platform.layers.some((l) => l.id === "default")) continue;
    checkedPlatforms += 1;
    const where = `Platform "${platform.id}"`;
    // The numerals scheme reaches symbols through its own layers.
    const usesNumerals = platform.layers.some((l) => hasKey(l, "K_NUMERALS"));
    if (usesNumerals) continue;
    if (!platform.layers.some((l) => l.id === "symbol")) {
      add(`${where}: no symbol layer.`,
        "Add a symbol layer of punctuation and symbols, and a K_SYMBOLS key on the other layers to reach it.");
      continue;
    }
    const unlinked = platform.layers.filter((l) => !isTouchSymbolFamilyLayer(l.id) && !hasKey(l, "K_SYMBOLS"))
      .map((l) => l.id);
    if (unlinked.length > 0) {
      add(`${where}: no K_SYMBOLS link key on: ${unlinked.join(", ")}.`,
        'Add a { "id": "K_SYMBOLS", "text": "*Symbol*", "sp": 1, "nextlayer": "symbol" } key beside the menu key of each layer (symbol-caps from the caps layers).');
    }
  }
  if (findings.length > 0) return checkFailed(CODE, findings);
  if (checkedPlatforms === 0) {
    return pass(CODE, ["No touch platform has a default layer: the symbols layer does not apply."]);
  }
  return pass(CODE, [`Checked ${checkedPlatforms} platform(s): the symbol layer exists and is linked.`]);
}
