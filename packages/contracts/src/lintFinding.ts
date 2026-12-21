export type LintSeverity = "info" | "hint" | "warning" | "error" | "fatal";

// "info" has no upstream compiler equivalent, hence -1.
export const LintSeverityNumeric: Record<LintSeverity, number> = {
  fatal: 0,
  error: 1,
  warning: 2,
  hint: 3,
  info: -1,
};

export type LintLayer = "A" | "A-prime" | "B" | "C";

export interface SourceLocation {
  file: string;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

export type LintCode =
  | `KM_ERROR_${string}`
  | `KM_WARN_${string}`
  | `KM_HINT_${string}`
  | `KM_FATAL_${string}`
  | `KM_INFO_${string}`
  | `KM_LINT_${string}`;

export type LintFindingOrigin = "authored" | "upstream";

export interface LintFinding {
  code: LintCode;
  severity: LintSeverity;
  layer: LintLayer;
  message: string;
  location?: SourceLocation;
  hint?: string;
  origin?: LintFindingOrigin;
}
