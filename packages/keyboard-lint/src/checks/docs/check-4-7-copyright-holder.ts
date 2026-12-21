// Check 4.7 — KM_LINT_COPYRIGHT_HOLDER_INCONSISTENT
// Criteria ("4.7-copyright-holder-consistent-across-files"): "Copyright
// holder name is identical across `LICENSE.md`, `.kmn`, `.kps`, `README.md`,
// and `HISTORY.md`." Absent files are skipped.

import type { DocLintInput } from "@keyboard-studio/contracts";
import { docFail, docMemberPath, passedFile, pluralS } from "./_shared.js";
import { checkPassed, type CheckResult } from "../criteria/_shared.js";

const HOLDER_SOURCES = ["license", "kmn", "kps", "readme", "history"] as const;

/** Every present copyright-holder string names the same holder. */
export function checkCopyrightHolder(input: DocLintInput): CheckResult {
  const code = "KM_LINT_COPYRIGHT_HOLDER_INCONSISTENT";
  const present = HOLDER_SOURCES.flatMap((source) => {
    const value = input.copyrightHolders[source];
    return value === undefined ? [] : [{ source, value }];
  });
  if (present.length < 2)
    return checkPassed(code, [
      `Only ${present.length} file${pluralS(present.length)} declare${present.length === 1 ? "s" : ""} ` +
        `a holder — nothing ` +
        `to compare.`,
    ]);
  const first = present[0]!.value;
  const path = docMemberPath("license-md", input.keyboardId);
  if (present.every(({ value }) => value === first))
    return passedFile(
      code, path,
      `Holder "${first}" consistent across ${present.length} files (${present.map((p) => p.source).join(", ")}).`,
    );
  const summary = present.map(({ source, value }) => `${source}: "${value}"`).join("; ");
  return docFail(code, {
    code: "KM_LINT_COPYRIGHT_HOLDER_INCONSISTENT", file: path,
    message: `Copyright holder is not identical across files: ${summary}.`,
    hint: `Use the same copyright holder name in LICENSE.md, the .kmn file, the .kps file, README.md, and HISTORY.md.`,
  });
}
