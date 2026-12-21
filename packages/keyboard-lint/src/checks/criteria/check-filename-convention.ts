// Check 1.15 — KM_LINT_FILENAME_CONVENTION (kmc KM0400F): lowercase
// extension; only alphanumerics, `-`, `_`, `+`, `.` (#4136, #4184).

import { checkPassed, failOne, type CheckResult } from "./_shared.js";

const NAME_CHARS = /^[A-Za-z0-9\-_+.]+$/;

/** 1.15 */
export function checkFilenameConvention(filePaths: readonly string[]): CheckResult {
  const offenders = filePaths.filter((p) => {
    const base = p.split("/").pop() ?? "";
    if (base === "") return false;
    const dot = base.lastIndexOf(".");
    // A leading dot is not an extension separator (`.gitignore`).
    const ext = dot <= 0 ? "" : base.slice(dot + 1);
    return (ext !== "" && ext !== ext.toLowerCase()) || !NAME_CHARS.test(base);
  });
  if (offenders.length > 0)
    return failOne({ code: "KM_LINT_FILENAME_CONVENTION",
      file: offenders[0]!,
      message: `File(s) do not follow the filename convention (lowercase extension; only ` +
      `alphanumerics, -, _, + and .): ${offenders.join(", ")}.`,
      hint: "Rename the file(s): lowercase the extension and remove any other characters.",
    });
  return checkPassed("KM_LINT_FILENAME_CONVENTION", [
    `Checked ${filePaths.length} file(s): all filenames follow the convention.`,
  ]);
}
