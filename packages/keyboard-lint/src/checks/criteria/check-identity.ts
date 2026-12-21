// Checks 1.6 (no "keyboard" in ID/folder/display name) / 7.7a (no
// underscores in display name) — spec 084. Display name: IR &NAME first,
// differing .kps name as a second surface.

import type { KeyboardIR, LintFinding } from "@keyboard-studio/contracts";
import { checkFailed, checkPassed, criteriaFinding, kmnPath, type CheckResult } from "./_shared.js";

function displayNames(ir: KeyboardIR, kpsDisplayName?: string): string[] {
  const names = [ir.header.name];
  if (kpsDisplayName !== undefined && kpsDisplayName !== ir.header.name) names.push(kpsDisplayName);
  return names.filter((n) => n.trim() !== "");
}

/** 1.6 */
export function checkIdContainsKeyboard(ir: KeyboardIR, kpsDisplayName?: string): CheckResult {
  const id = ir.header.keyboardId;
  const checked = [`ID: ${id}`];
  const findings: LintFinding[] = [];
  if (/keyboard/i.test(id))
    findings.push(
      criteriaFinding({
        code: "KM_LINT_ID_CONTAINS_KEYBOARD",
        file: kmnPath(id),
        message: `Keyboard ID (and folder name) "${id}" contains the word "keyboard".`,
        hint: 'Rename the keyboard so its ID does not contain the word "keyboard".',
      }),
    );
  for (const name of displayNames(ir, kpsDisplayName)) {
    checked.push(`display name: "${name}"`);
    if (/keyboard/i.test(name))
      findings.push(
        criteriaFinding({
          code: "KM_LINT_ID_CONTAINS_KEYBOARD",
          file: kmnPath(id),
          message: `Display name "${name}" contains the word "keyboard".`,
          hint: 'Remove the word "keyboard" from the display name — the name already names a keyboard.',
        }),
      );
  }
  return findings.length > 0
    ? checkFailed("KM_LINT_ID_CONTAINS_KEYBOARD", findings)
    : checkPassed("KM_LINT_ID_CONTAINS_KEYBOARD", [`Checked ${checked.join("; ")}: no "keyboard".`]);
}

/** 7.7a */
export function checkDisplayNameUnderscore(ir: KeyboardIR, kpsDisplayName?: string): CheckResult {
  const names = displayNames(ir, kpsDisplayName);
  if (names.length === 0)
    return checkPassed("KM_LINT_DISPLAY_NAME_UNDERSCORE", ["No display name declared to check."]);
  const offenders = names.filter((name) => name.includes("_"));
  if (offenders.length > 0)
    return checkFailed(
      "KM_LINT_DISPLAY_NAME_UNDERSCORE",
      offenders.map((name) =>
        criteriaFinding({
          code: "KM_LINT_DISPLAY_NAME_UNDERSCORE",
          file: kmnPath(ir.header.keyboardId),
          message: `Display name "${name}" contains a literal underscore.`,
          hint: "Use spaces instead of underscores in the display name.",
        }),
      ),
    );
  return checkPassed("KM_LINT_DISPLAY_NAME_UNDERSCORE", [
    `Checked display name(s): ${names.map((n) => `"${n}"`).join(", ")} — no underscores.`,
  ]);
}
