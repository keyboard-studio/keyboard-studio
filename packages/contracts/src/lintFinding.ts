// spec.md section 10: validator and lint engine (Layer A/B/C)

/**
 * Diagnostic severity levels. Names align with the upstream `keymanapp/keyman`
 * `IKeymanError::Severity` enum (`kesFatal`, `kesError`, `kesWarning`, `kesHint`) — see
 * {@link LintSeverityNumeric}. `"info"` is studio-only: it does NOT exist upstream and is intended
 * for Layer C hygiene messages that are notable but never blocking. Layer A and Layer B validators
 * MUST NOT emit `"info"` — downgrade to `"hint"` if the finding has no compiler-level severity.
 * Layer A' MAY emit `"info"` only for check I4 (opaque-feature inventory), which is always
 * non-blocking.
 */
export type LintSeverity = "info" | "hint" | "warning" | "error" | "fatal";

/**
 * Numeric severity codes matching upstream `IKeymanError::Severity` for interop. `info` is
 * studio-specific (no upstream value; Layer C only) and uses `-1`.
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
 * Studio-namespaced lint-code type. The studio uses its own `KM_*` namespace (`KM_ERROR_*`,
 * `KM_WARN_*`, `KM_HINT_*`, `KM_FATAL_*`, `KM_INFO_*`, `KM_LINT_*`) rather than upstream's codes
 * (`ERROR_*`, `WARN_*`, `HINT_*`, `FATAL_*`) because the upstream `KmnCompilerMessages` class is
 * marked `@internal` — depending on its exact identifiers would couple us to a private upstream
 * surface. ValidatorService implementations translate upstream codes at the boundary
 * (`ERROR_DuplicateGroup` → `KM_ERROR_DUPLICATE_GROUP`); `KM_LINT_*` is Layer C and has no upstream
 * equivalent. Codes are SCREAMING_SNAKE under the prefix; the suffix should be a stable English
 * identifier of the failure mode.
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
 * Provenance of a {@link LintFinding}. `"upstream"` means the finding was present in a fetched
 * release-tree source file before the user made any edit; the chip rail renders these muted and
 * excludes them from the submit-block threshold until the file is touched. Omit (or `"authored"`)
 * for findings the user caused.
 * @see CLAUDE.md "Issue closure policy" / #39 cycle-3 km-validator review
 */
export type LintFindingOrigin = "authored" | "upstream";

/**
 * Compile-target platform of a diagnostic, set by the kmc-kmn compiler boundary
 * (`packages/engine/src/compiler`): "desktop" for the .kmn rules / desktop target, "web" for
 * KeymanWeb/touch diagnostics (the KmwCompiler namespace `0x7000` plus web-only KmnCompiler codes,
 * e.g. touch-layout and KeymanWeb-support codes). Absent means unowned / platform-agnostic
 * (synthesized diagnostics, package-compiler findings): general panels MUST show these, and desktop
 * panes show them too, excluding only explicitly "web" diagnostics. Never silently dropped.
 * @see #2378
 */
export type DiagnosticPlatform = "desktop" | "web";

export interface LintFinding {
  /** Studio-namespaced code (e.g. `"KM_ERROR_DUPLICATE_STORE"`); see {@link LintCode}. */
  code: LintCode;
  severity: LintSeverity;
  layer: LintLayer;
  message: string;
  location?: SourceLocation;
  /** Plain-language remediation shown as a lint chip. */
  hint?: string;
  /**
   * Provenance of this finding. When "upstream", the chip rail mutes it and does not count it
   * toward the Submit-blocked threshold. Default (absent) is "authored".
   */
  origin?: LintFindingOrigin;
  /** Compile-target platform (see {@link DiagnosticPlatform}); absent means show it in every panel. */
  platform?: DiagnosticPlatform;
  /**
   * /review only: whether the file the finding points at is part of the judged pull request's
   * changed paths ("changed") or was already in the keyboard before the PR ("unchanged"). Absent
   * when the target is not a PR, or the finding's file is synthetic or empty. Distinct from
   * {@link LintFinding.origin}, which mutes chips; this only annotates evidence and never changes a
   * status.
   */
  prDelta?: "changed" | "unchanged";
}
