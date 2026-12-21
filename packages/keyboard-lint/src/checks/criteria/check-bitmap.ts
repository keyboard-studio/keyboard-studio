// Check 7.9 — KM_LINT_BITMAP_PLACEHOLDER (spec 084). &BITMAP must name
// the real .ico (not a template placeholder) and exist in the package.
// Raw .storeDirectives are a fallback for IRs from other producers.

import { storeItemText, type KeyboardIR } from "@keyboard-studio/contracts";
import { baseNameLower, checkPassed, failOne, kmnPath, type CheckResult } from "./_shared.js";

const PLACEHOLDER_BITMAPS: ReadonlySet<string> = new Set(["qaa.ico"]);

export function bitmapReference(ir: KeyboardIR): string | undefined {
  for (const store of ir.stores) {
    if (!store.isSystem || store.name.toUpperCase() !== "BITMAP") continue;
    const value = store.items.map((item) => storeItemText(item)).join("").trim();
    if (value !== "") return value;
  }
  for (const body of ir.header.storeDirectives) {
    const m = /&?BITMAP\b[^'"]*['"]([^'"]+)['"]/i.exec(body);
    if (m?.[1]) return m[1].trim();
  }
  return undefined;
}

/** 7.9 */
export function checkBitmapPlaceholder(ir: KeyboardIR, filePaths: readonly string[]): CheckResult {
  const ref = bitmapReference(ir);
  if (ref === undefined)
    return checkPassed("KM_LINT_BITMAP_PLACEHOLDER", ["No store(&BITMAP) reference to check."]);
  const base = baseNameLower(ref);
  const placeholder = PLACEHOLDER_BITMAPS.has(base);
  if (placeholder || !filePaths.some((p) => baseNameLower(p) === base))
    return failOne({ code: "KM_LINT_BITMAP_PLACEHOLDER",
      file: kmnPath(ir.header.keyboardId),
      message: placeholder
        ? `store(&BITMAP) references "${ref}", a template placeholder, not this keyboard's own icon.`
        : `store(&BITMAP) references "${ref}", but no such .ico file is in the package.`,
      hint: placeholder
        ? "Point &BITMAP at the keyboard's actual .ico file."
        : "Add the referenced .ico to the package, or point &BITMAP at the icon that ships.",
    });
  return checkPassed("KM_LINT_BITMAP_PLACEHOLDER", [
    `store(&BITMAP) references "${ref}", present in the package.`,
  ]);
}
