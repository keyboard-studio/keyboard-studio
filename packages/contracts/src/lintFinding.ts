// spec.md section 10: validator and lint engine (Layer A/B/C)

/**
 * Names follow upstream `IKeymanError::Severity`. "info" is studio-only, for non-blocking Layer C
 * hygiene messages: Layer A and B must not emit it, and Layer A' only for check I4.
 */
export type LintSeverity = "info" | "hint" | "warning" | "error" | "fatal";

/**
 * Upstream `IKeymanError::Severity` codes; `info` has no upstream value.
 * @see https://github.com/keymanapp/keyman/blob/master/windows/docs/engine/api/IKeymanError/Severity.md
 */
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

/**
 * The studio's own `KM_*` namespace, not upstream's `ERROR_*` codes: the upstream
 * `KmnCompilerMessages` class is `@internal`. ValidatorService implementations translate at the
 * boundary (`ERROR_DuplicateGroup` → `KM_ERROR_DUPLICATE_GROUP`); `KM_LINT_*` is Layer C.
 * @see spec.md §10 — validator and lint engine
 * @see #87 — wrapper-namespace decision
 */
export type LintCode =
  | `KM_ERROR_${string}`
  | `KM_WARN_${string}`
  | `KM_HINT_${string}`
  | `KM_FATAL_${string}`
  | `KM_INFO_${string}`
  | `KM_LINT_${string}`;

/**
 * "upstream": present in a fetched release-tree source before any user edit; the chip rail mutes
 * it and leaves it out of the submit-block threshold until the file is touched.
 * @see CLAUDE.md "Issue closure policy" / #39 cycle-3 km-validator review
 */
export type LintFindingOrigin = "authored" | "upstream";

/**
 * Set by the kmc-kmn compiler boundary: "desktop" for the .kmn rules, "web" for KeymanWeb/touch
 * diagnostics. Absent means platform-agnostic: every panel shows it.
 * @see #2378
 */
export type DiagnosticPlatform = "desktop" | "web";

export interface LintFinding {
  code: LintCode;
  severity: LintSeverity;
  layer: LintLayer;
  message: string;
  location?: SourceLocation;
  /** Plain-language remediation shown as a lint chip. */
  hint?: string;
  /** Absent means "authored". */
  origin?: LintFindingOrigin;
  platform?: DiagnosticPlatform;
  /**
   * /review only: whether the finding's file is among the judged pull request's changed paths.
   * Annotates evidence; unlike `origin` it never changes a status.
   */
  prDelta?: "changed" | "unchanged";
}
