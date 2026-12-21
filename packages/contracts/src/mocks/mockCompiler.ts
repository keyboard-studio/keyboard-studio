import type { CompilerService } from "../compiler";
import { mixedDiagnosticsResult } from "../fixtures/index";

let warm = false;
let loading: Promise<void> | null = null;

export const mockCompiler: CompilerService = {
  init() {
    return (loading ??= Promise.resolve().then(() => {
      warm = true;
    }));
  },
  isReady() {
    return warm;
  },
  compile(_fs, _keyboardId) {
    return Promise.resolve({ ...mixedDiagnosticsResult, isWarmCompile: warm });
  },
};
