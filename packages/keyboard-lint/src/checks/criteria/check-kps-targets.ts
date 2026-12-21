// Check 8.13 — KM_LINT_KPS_TARGETS_MISMATCH (spec 084 Batch 2).

import type { KeyboardIR } from "@keyboard-studio/contracts";
import { baseNameLower, checkFailed, checkPassed, type CheckResult, criteriaFinding, kmnPath } from "./_shared.js";

const ALL_TARGETS: readonly string[] = ["windows", "macosx", "linux", "web", "mobile", "tablet"];
const DESKTOP_TARGETS: ReadonlySet<string> = new Set(["windows", "macosx", "linux"]);
const WEB_TARGETS: ReadonlySet<string> = new Set(["web", "mobile", "tablet"]);

const expandTargets = (targets: readonly string[]): Set<string> =>
  new Set(targets.flatMap((t) => (t.toLowerCase() === "any" ? ALL_TARGETS : [t.toLowerCase()])));
const setDifference = (a: Set<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x)).sort();

/** 8.13 — .kmn targets, .kps targets, and shipped compiled files disagree → finding. */
export function checkKpsTargetsMatch(input: {
  ir: KeyboardIR;
  kpsTargets: readonly string[];
  kpsFileNames: readonly string[];
  kpsPath: string;
}): CheckResult {
  const code = "KM_LINT_KPS_TARGETS_MISMATCH";
  const kmnTargets = expandTargets(input.ir.header.targets);
  const kpsTargets = expandTargets(input.kpsTargets);
  const problems: string[] = [];

  // Empty .kps <Targets>: skip declared-set comparison only, shipped checks run.
  const onlyKmn = kpsTargets.size > 0 ? setDifference(kmnTargets, kpsTargets) : [];
  const onlyKps = setDifference(kpsTargets, kmnTargets);
  if (onlyKmn.length > 0 || onlyKps.length > 0) {
    const parts = [
      ...(onlyKmn.length > 0 ? [`in the .kmn but not the .kps: ${onlyKmn.join(", ")}`] : []),
      ...(onlyKps.length > 0 ? [`in the .kps but not the .kmn: ${onlyKps.join(", ")}`] : []),
    ];
    problems.push(`Declared targets differ (${parts.join("; ")})`);
  }

  const fileNames = input.kpsFileNames.map(baseNameLower);
  const shipsJs = fileNames.some((n) => n.endsWith(".js"));
  const shipsKmx = fileNames.some((n) => n.endsWith(".kmx"));
  const declared = new Set([...kmnTargets, ...kpsTargets]);
  const ships = (ext: string, set: ReadonlySet<string>, what: string, names: string): void => {
    if (fileNames.some((n) => n.endsWith(ext)) && ![...declared].some((t) => set.has(t)))
      problems.push(`the .kps ships a compiled ${what}, but neither the .kmn nor the .kps declares a ${names} target`);
  };
  ships(".js", WEB_TARGETS, ".js build", "web, mobile, or tablet");
  ships(".kmx", DESKTOP_TARGETS, ".kmx", "windows, macosx, or linux");

  if (problems.length === 0) {
    const shipped = [ ...(shipsJs ? [".js"] : []), ...(shipsKmx ? [".kmx"] : [])];
    return checkPassed(code, [
      `.kmn targets: ${[...kmnTargets].sort().join(" ") || "(none)"}; .kps targets: ${[...kpsTargets].sort().join(" ") || "(none)"}; ships: ${shipped.length > 0 ? shipped.join(", ") : "no compiled builds"} — all agree.`,
    ]);
  }
  return checkFailed("KM_LINT_KPS_TARGETS_MISMATCH", [criteriaFinding({
    code: "KM_LINT_KPS_TARGETS_MISMATCH",
      file: input.kpsPath !== "" ? input.kpsPath : kmnPath(input.ir.header.keyboardId),
    message: `Package targets do not agree: ${problems.join("; ")}.`,
    hint: "Make the .kmn &TARGETS, the .kps <Targets>, and the compiled files listed in the .kps describe the same platforms.",
    })]);
}
