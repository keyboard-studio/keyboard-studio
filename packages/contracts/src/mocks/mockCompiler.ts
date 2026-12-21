import type { CompilerService } from "../compiler";
import { mixedDiagnosticsResult } from "../fixtures/index";

let warm = false;
let loading: Promise<void> | undefined;

export const mockCompiler: CompilerService = {
  init: () =>
    (loading ??= Promise.resolve().then(() => {
      warm = true;
    })),
  isReady: () => warm,
  compile: () => Promise.resolve({ ...mixedDiagnosticsResult, isWarmCompile: warm }),
};
