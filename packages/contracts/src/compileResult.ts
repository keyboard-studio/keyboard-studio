// spec.md section 4 / section 8 step 11: compiler service (kmcmplib WASM)
import type { LintFinding } from "./lintFinding";

export interface CompileArtifact {
  filename: string;
  /** Opaque to consumers: a `blob:` URL in the browser; a `file://` URI, `data:` URI or relative path in Node. */
  url: string;
  sizeBytes: number;
  /** Raw bytes, set where the compiler has them (Node tests, the headless simulator pipeline). */
  data?: Uint8Array;
}

/**
 * Layer A only: the kmcmplib WASM oracle runs the 5 deep checks of spec §10. Layer B (validator)
 * and Layer C (lint engine) findings must not appear here. The package compiler
 * (`@keymanapp/kmc-package`) is a second Layer A producer, under `KM_*_KMP_*` codes.
 * @see spec.md §10
 * @see #93 (this narrowing decision)
 */
export type CompilerDiagnostic = LintFinding & { layer: "A" };

/**
 * `success` and `artifacts` (#94): true means artifacts are non-empty; false with artifacts means
 * recoverable errors and partial artifacts the preview may load; false without means parse-fatal,
 * and the preview must hide.
 * @see spec.md §4 (compiler service)
 * @see spec.md §8 step 11
 */
export interface CompileResult {
  /** No `error`/`fatal` diagnostics were produced. */
  success: boolean;
  artifacts: CompileArtifact[];
  diagnostics: CompilerDiagnostic[];
  /**
   * Wall-clock ms of this call (#92), including WASM load on the first one: filter on
   * `isWarmCompile` before applying the 100-300 ms target from spec §4.
   */
  compileMs: number;
  /** The WASM binary was already instantiated before this call. */
  isWarmCompile: boolean;
}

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
