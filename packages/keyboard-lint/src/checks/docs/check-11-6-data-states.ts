// Check 11.6 — KM_LINT_PHP_DATA_STATES_INCOMPLETE
// Criteria ("11.6-php-osk-data-states-all-layers"): "`data-states` values
// naming layers that don't exist — phantom layers" (complement of 11.2).

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, extractDataStatesLayers, passedFile, pluralS } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** Every layer named in `data-states` is a real layer of the keyboard. */
export function checkDataStatesComplete(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_DATA_STATES_INCOMPLETE";
  const text = input.members["help-php"];
  if (text === undefined) return checkPassed(code, ["No help.php to check."]);
  const path = docMemberPath("help-php", input.keyboardId);
  const named = extractDataStatesLayers(text);
  if (named.length === 0)
    return passedFile(code, path, "No data-states attribute — OSK syntax not used.");
  const phantom = named.filter((l) => !input.layerIds.includes(l));
  if (phantom.length === 0)
    return passedFile(code, path, `All ${named.length} data-states layer${pluralS(named.length)} exist.`);
  return docFail(code, {
    code: "KM_LINT_PHP_DATA_STATES_INCOMPLETE", file: path,
    message: `${path}'s data-states attribute names layer(s) that do not exist: ${phantom.join(", ")}.`,
    hint: `Remove ${phantom.join(", ")} from data-states, or add the missing layer(s) to the keyboard.`,
  });
}
