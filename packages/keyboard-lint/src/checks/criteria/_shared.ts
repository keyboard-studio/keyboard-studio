// Shared helpers for the spec 084 criteria checks. Pure functions of
// explicit inputs via contracts' CriteriaLintInput (contracts-only
// dependency, spec §10).

import type { LintFinding } from "@keyboard-studio/contracts";

export interface FindingInput {
  code: LintFinding["code"];
  file: string;
  message: string;
  hint: string;
  line?: number;
}

/**
 * One Layer C finding; `line` 1-based, default 0 = whole file. The code
 * MUST stay an object literal (`{ code: "KM_LINT_…", … }`): the catalog
 * drift guard scans sources for `code:` literals.
 */
export function criteriaFinding(input: FindingInput): LintFinding {
  return {
    code: input.code,
    severity: "warning",
    layer: "C",
    message: input.message,
    location: { file: input.file, line: input.line ?? 0 },
    hint: input.hint,
  };
}

/** One check's result: lint code, findings, met-case details. */
export interface CheckResult {
  code: string;
  findings: LintFinding[];
  verified: string[];
}

/** A passing check with verified details. */
export function checkPassed(code: string, verified: string[] = []): CheckResult {
  return { code, findings: [], verified };
}

/** A failing check with findings (verified details omitted on failure). */
export function checkFailed(code: string, findings: LintFinding[]): CheckResult {
  return { code, findings, verified: [] };
}

/** A failing check carrying exactly one finding. */
export function failOne(input: FindingInput): CheckResult {
  return checkFailed(input.code, [criteriaFinding(input)]);
}

/** Merge check results into combined findings + per-code verified-details map. */
export function mergeResults(...results: CheckResult[]): {
  findings: LintFinding[];
  verifiedByCode: Map<string, string[]>;
} {
  const verifiedByCode = new Map<string, string[]>();
  for (const r of results) if (r.verified.length > 0) verifiedByCode.set(r.code, r.verified);
  return { findings: results.flatMap((r) => r.findings), verifiedByCode };
}

/** The conventional VFS path of the judged keyboard's .kmn source. */
export function kmnPath(keyboardId: string): string {
  return `source/${keyboardId}.kmn`;
}

/** Basename of a VFS or .kps member path (either separator), lowercased. */
export function baseNameLower(path: string): string {
  return (path.split(/[\\/]/).pop() ?? "").toLowerCase();
}
