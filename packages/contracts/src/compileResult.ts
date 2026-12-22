// spec.md section 4 / section 8 step 11: compiler service (kmcmplib WASM)
import type { LintFinding } from "./lintFinding";

export interface CompileArtifact {
  /** e.g. "tyv.kmx", "tyv.kvk", "tyv.js". */
  filename: string;
  /**
   * URL the consumer can fetch / present for download: a `blob:` URL (`URL.createObjectURL()`) in
   * browsers; a `file://` URI, `data:` URI or relative path in Node (compiler service tests, CI,
   * headless runs). The compiler-service implementation chooses the form per environment; opaque to
   * consumers, who just pass it to the download / preview site or pipe its bytes downstream.
   */
  url: string;
  sizeBytes: number;
  /**
   * Raw bytes, set where the compiler has access to the raw kmc-kmn artifact data (Node tests, the
   * headless simulator pipeline). Optional — consumers that only need `url` for download are
   * unaffected when it is absent. The simulate() entry-point uses it to decode the `.js` artifact
   * without a round-trip through a blob URL.
   */
  data?: Uint8Array;
}

/**
 * Diagnostic produced by a compile pass, narrowed to Layer A only: the kmcmplib WASM oracle runs
 * the 5 deep checks listed in spec §10 (CAPS/NCAPS consistency, unreachable rules, `platform()`
 * parsing, `context(N)` offset, named code constants). Layer B style findings come from
 * `ValidatorService.validate()`; Layer C hygiene findings from `LintEngineService.lint()` at
 * phase-exit. They MUST NOT appear here.
 *
 * Second Layer-A producer: the package compiler (`@keymanapp/kmc-package`, via
 * `engine/src/output/kmp.ts`) also emits these, under `KM_*_KMP_*` codes. It is a compiler like
 * kmcmplib — it fails a build on a missing member or an invalid descriptor — so its findings belong
 * in Layer A. Not a layering violation; the narrowing is about *severity of concern*, not about
 * which binary produced the finding.
 * @see spec.md §10
 * @see #93 (this narrowing decision)
 */
export type CompilerDiagnostic = LintFinding & { layer: "A" };

/**
 * Result of one `kmcmplib` WASM compile pass.
 *
 * `success` ↔ `artifacts` (#94):
 * - `success: true` → `artifacts` always non-empty (`.kmx`, `.kvk`, and — when a touch layout
 *   exists — `.js`); may still carry `warning` / `hint` / `info` diagnostics.
 * - `success: false` + `artifacts` non-empty → recoverable errors; kmcmplib stripped the offending
 *   rules and emitted partial artifacts. The live-preview pane MAY load them for best-effort
 *   rendering.
 * - `success: false` + `artifacts` empty → parse-fatal (unterminated string, syntax error before
 *   group declaration, etc.). Nothing usable; the preview MUST hide.
 * @see spec.md §4 (compiler service)
 * @see spec.md §8 step 11
 */
export interface CompileResult {
  /** No `error`/`fatal` diagnostics were produced. */
  success: boolean;
  artifacts: CompileArtifact[];
  diagnostics: CompilerDiagnostic[];
  /**
   * Wall-clock ms of this call (#92). INCLUDES WASM-load cost on the first call (typically
   * 1000-3000 ms over network): filter on `isWarmCompile === true` before applying the 100-300 ms
   * target from spec §4 to telemetry / perf dashboards.
   */
  compileMs: number;
  /**
   * The WASM binary was already instantiated before this call (so `compileMs` is just the
   * per-keyboard compile cost); false on the very first call after page load / service init.
   */
  isWarmCompile: boolean;
}

/**
 * Input shape for {@link makeCompileResult}. Mirrors {@link CompileResult} exactly today (all
 * fields required). The factory exists for symmetry with {@link makePattern} /
 * {@link makeStartKeyboard} and as a forward-compatible anchor when optional fields land.
 */
export type CompileResultInit = {
  success: boolean;
  artifacts: CompileArtifact[];
  diagnostics: CompilerDiagnostic[];
  compileMs: number;
  isWarmCompile: boolean;
};

/** @see spec.md §4 (compiler service) */
export function makeCompileResult(init: CompileResultInit): CompileResult {
  const { success, artifacts, diagnostics, compileMs, isWarmCompile } = init;
  return { success, artifacts, diagnostics, compileMs, isWarmCompile };
}
