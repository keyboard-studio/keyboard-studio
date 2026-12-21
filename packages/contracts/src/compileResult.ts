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
  return {
    success: init.success,
    artifacts: init.artifacts,
    diagnostics: init.diagnostics,
    compileMs: init.compileMs,
    isWarmCompile: init.isWarmCompile,
  };
}
