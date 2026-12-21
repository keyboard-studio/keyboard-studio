import type { LintFinding } from "./lintFinding";

export interface CompileArtifact {
  filename: string;
  url: string;
  sizeBytes: number;
  data?: Uint8Array;
}

export type CompilerDiagnostic = LintFinding & { layer: "A" };

export type CompileResultInit = {
  success: boolean;
  artifacts: CompileArtifact[];
  diagnostics: CompilerDiagnostic[];
  compileMs: number;
  isWarmCompile: boolean;
};

export interface CompileResult extends CompileResultInit {}

export function makeCompileResult(init: CompileResultInit): CompileResult {
  const { success, artifacts, diagnostics, compileMs, isWarmCompile } = init;
  return { success, artifacts, diagnostics, compileMs, isWarmCompile };
}
