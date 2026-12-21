// Check 11.2 — KM_LINT_PHP_OSK_LAYERS_INCOMPLETE
// Criteria ("11.2-php-osk-all-layers"): "If using OSK syntax, all desktop and
// mobile layers are listed in `data-states`." Complement of 11.6 (phantom
// layers); silent when no data-states attribute (OSK syntax not used).

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, extractDataStatesLayers, passedFile, pluralS } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** Every real layer is listed in the help page's `data-states`. */
export function checkOskLayersListed(input: DocLintInput): CheckResult {
  const code = "KM_LINT_PHP_OSK_LAYERS_INCOMPLETE";
  const text = input.members["help-php"];
  if (text === undefined) return checkPassed(code, ["No help.php to check."]);
  const path = docMemberPath("help-php", input.keyboardId);
  const named = extractDataStatesLayers(text);
  if (named.length === 0)
    return passedFile(code, path, "No data-states attribute — OSK syntax not used.");
  const missing = input.layerIds.filter((l) => !named.includes(l));
  if (missing.length === 0)
    return passedFile(
      code, path,
      `All ${input.layerIds.length} layer${pluralS(input.layerIds.length)} listed in data-states.`,
    );
  return docFail(code, {
    code: "KM_LINT_PHP_OSK_LAYERS_INCOMPLETE", file: path,
    message: `${path}'s data-states attribute does not list layer(s): ${missing.join(", ")}.`,
    hint: `Add ${missing.join(", ")} to data-states so every layer is listed.`,
  });
}
