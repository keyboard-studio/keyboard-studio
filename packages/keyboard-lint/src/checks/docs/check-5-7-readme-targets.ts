// Check 5.7 — KM_LINT_README_TARGETS_MISMATCH
// Criteria ("5.7-readme-targets-match-kmn"): "Targets listed in README.md
// match those in the `.kmn`" (spec 080 US7-2). Both sides expand to concrete
// platforms, so `any` matches "Windows, macOS, Linux, Web, iOS, Android".

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, expandPlatforms, parseReadmePlatforms, passedFile } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

/** README's "Supported Platforms" covers exactly the `.kmn` TARGETS. */
export function checkReadmeTargets(input: DocLintInput): CheckResult {
  const code = "KM_LINT_README_TARGETS_MISMATCH";
  const text = input.members["readme-md"];
  if (text === undefined) return checkPassed(code, ["No README.md to check."]);
  const listedSet = expandPlatforms(parseReadmePlatforms(text));
  const targetSet = expandPlatforms(input.targets);
  const missing = [...targetSet].filter((t) => !listedSet.has(t));
  const extra = [...listedSet].filter((t) => !targetSet.has(t));
  const path = docMemberPath("readme-md", input.keyboardId);
  if (missing.length === 0 && extra.length === 0)
    return passedFile(
      code, path,
      `README targets [${[...listedSet].sort().join(", ")}] match .kmn targets [${[...targetSet].sort().join(", ")}].`,
    );
  const parts = [
    ...(missing.length > 0 ? [`missing: ${missing.join(", ")}`] : []),
    ...(extra.length > 0 ? [`extra: ${extra.join(", ")}`] : []),
  ];
  return docFail(code, {
    code: "KM_LINT_README_TARGETS_MISMATCH", file: path,
    message: `README.md's Supported Platforms list does not match the .kmn TARGETS (${parts.join("; ")}).`,
    hint: `Update README.md's Supported Platforms list so it names exactly the .kmn TARGETS platforms.`,
  });
}
